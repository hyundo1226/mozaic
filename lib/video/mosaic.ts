/**
 * 모자이크 filtergraph 생성.
 *
 * 프레임을 직접 다루지 않고 ffmpeg filtergraph로 표현한다. 영역마다 원본에서 해당
 * 부분을 잘라내(crop) 뭉갠 뒤 제자리에 다시 얹는다(overlay). 잘라내는 위치는 시간 t의
 * 함수라서 대상이 움직여도 따라간다.
 */

import type { MosaicRegion, MosaicStyle } from "./types";

/** 모자이크 강도 최소·최대·기본값 (0~100). */
export const MIN_STRENGTH = 0;
export const MAX_STRENGTH = 100;
export const DEFAULT_STRENGTH = 65;

/** 영역이 이보다 작으면 crop이 불안정해서 무시한다. */
const MIN_REGION_PX = 8;

export interface FrameSize {
  width: number;
  height: number;
}

export interface MosaicGraph {
  /** `-filter_complex`에 넣을 문자열. 영역이 하나도 없으면 빈 문자열. */
  filter: string;
  /** 최종 비디오 스트림 라벨 (예: `[vmosaic]`). 영역이 없으면 null. */
  outputLabel: string | null;
  /** 실제로 그래프에 들어간 영역 수. */
  appliedRegions: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** 짝수로 내림. yuv420p는 크로마가 2x2로 묶여 홀수 크기를 싫어한다. */
const toEven = (value: number) => Math.max(2, Math.floor(value / 2) * 2);

/** 필터 문자열에 넣을 숫자. 지수 표기와 불필요한 자릿수를 없앤다. */
function num(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "0";
  const fixed = value.toFixed(digits);
  return fixed.replace(/\.?0+$/, "") || "0";
}

/**
 * 강도(0~100)를 픽셀 블록 한 변의 크기로 바꾼다.
 *
 * 영역의 짧은 변을 몇 칸으로 쪼갤지로 계산하기 때문에, 영역이 크든 작든 화면에서
 * 보이는 거칠기가 비슷하다.
 */
export function blockSizeFor(strength: number, shortSidePx: number): number {
  const k = clamp(strength, MIN_STRENGTH, MAX_STRENGTH) / 100;
  const cellsAcross = Math.round(36 - 32 * k); // 강도 0 → 36칸(고움), 100 → 4칸(거침)
  return Math.max(2, Math.round(shortSidePx / Math.max(1, cellsAcross)));
}

/**
 * 픽셀 모자이크가 영역을 몇 칸으로 쪼개는지.
 *
 * 서버(filtergraph)와 편집기 미리보기가 같은 값을 써야 화면과 결과물이 일치한다.
 */
export function pixelGrid(
  strength: number,
  width: number,
  height: number,
): { cols: number; rows: number } {
  const block = blockSizeFor(strength, Math.min(width, height));
  return {
    cols: Math.max(1, Math.round(width / block)),
    rows: Math.max(1, Math.round(height / block)),
  };
}

/** 강도(0~100)를 가우시안 블러 시그마로 바꾼다. */
export function blurSigmaFor(strength: number, shortSidePx: number): number {
  const k = clamp(strength, MIN_STRENGTH, MAX_STRENGTH) / 100;
  return Math.max(1, (shortSidePx / 6) * (0.15 + 0.85 * k));
}

/**
 * 키프레임들을 시간 t에 대한 ffmpeg 표현식으로 펼친다.
 *
 * 첫 키프레임 이전에는 첫 값, 마지막 이후에는 마지막 값으로 고정하고 그 사이는 선형 보간한다.
 * 결과는 [0, limit] 범위로 잘라서 crop이 프레임 밖을 집지 않게 한다.
 */
export function positionExpression(
  points: Array<{ time: number; value: number }>,
  limit: number,
): string {
  if (points.length === 0) return "0";
  const sorted = [...points].sort((a, b) => a.time - b.time);
  const bounded = (raw: string) => `max(0\\,min(${num(limit)}\\,${raw}))`;

  if (sorted.length === 1) return bounded(num(sorted[0].value));

  // 뒤에서부터 감싸 올라가며 중첩 if를 만든다.
  let expr = num(sorted[sorted.length - 1].value);
  for (let i = sorted.length - 2; i >= 0; i -= 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const span = b.time - a.time;
    const delta = b.value - a.value;
    const sign = delta < 0 ? "-" : "+";
    const segment =
      span <= 0
        ? num(b.value)
        : `${num(a.value)}${sign}${num(Math.abs(delta))}*(t-${num(a.time, 3)})/${num(span, 3)}`;
    expr = `if(lt(t\\,${num(b.time, 3)})\\,${segment}\\,${expr})`;
  }
  // 첫 키프레임 이전 구간은 첫 값으로 고정.
  expr = `if(lt(t\\,${num(sorted[0].time, 3)})\\,${num(sorted[0].value)}\\,${expr})`;
  return bounded(expr);
}

/** 영역을 뭉개는 필터 체인. crop 결과 스트림에 이어 붙는다. */
function effectChain(style: MosaicStyle, strength: number, w: number, h: number): string {
  const shortSide = Math.min(w, h);
  switch (style) {
    case "blur":
      return `gblur=sigma=${num(blurSigmaFor(strength, shortSide))}:steps=2`;
    case "black":
      return "drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill";
    case "pixelate":
    default: {
      const { cols, rows } = pixelGrid(strength, w, h);
      // 축소 후 최근접 이웃으로 다시 키우면 계단 모양 모자이크가 된다.
      return `scale=${cols}:${rows}:flags=neighbor,scale=${w}:${h}:flags=neighbor`;
    }
  }
}

interface ResolvedRegion {
  region: MosaicRegion;
  w: number;
  h: number;
  xExpr: string;
  yExpr: string;
  start: number;
  end: number;
  strength: number;
}

/** 정규화 좌표를 픽셀로 바꾸고, 화면 밖으로 나가거나 너무 작은 영역을 걸러낸다. */
function resolveRegions(
  regions: MosaicRegion[],
  frame: FrameSize,
  globalStrength: number,
  duration: number,
): ResolvedRegion[] {
  const resolved: ResolvedRegion[] = [];

  for (const region of regions) {
    if (!region.keyframes || region.keyframes.length === 0) continue;

    const w = toEven(clamp(Math.round(region.width * frame.width), 0, frame.width));
    const h = toEven(clamp(Math.round(region.height * frame.height), 0, frame.height));
    if (w < MIN_REGION_PX || h < MIN_REGION_PX) continue;

    const start = clamp(region.start, 0, duration);
    const end = clamp(region.end, 0, duration);
    if (end - start < 0.02) continue;

    const xPoints = region.keyframes.map((kf) => ({
      time: kf.time,
      value: kf.x * frame.width,
    }));
    const yPoints = region.keyframes.map((kf) => ({
      time: kf.time,
      value: kf.y * frame.height,
    }));

    resolved.push({
      region,
      w,
      h,
      xExpr: positionExpression(xPoints, frame.width - w),
      yExpr: positionExpression(yPoints, frame.height - h),
      start,
      end,
      strength: region.strength ?? globalStrength,
    });
  }

  return resolved;
}

/**
 * 모자이크 filtergraph를 만든다.
 *
 * @param inputLabel 원본 비디오 스트림 라벨 (보통 `0:v`)
 */
export function buildMosaicGraph(
  regions: MosaicRegion[],
  frame: FrameSize,
  globalStrength: number,
  duration: number,
  inputLabel = "0:v",
): MosaicGraph {
  const resolved = resolveRegions(regions, frame, globalStrength, duration);
  if (resolved.length === 0) {
    return { filter: "", outputLabel: null, appliedRegions: 0 };
  }

  const steps: string[] = [];
  const sourceLabels = resolved.map((_, i) => `src${i}`);

  steps.push(`[${inputLabel}]split=${resolved.length + 1}[base]${sourceLabels.map((l) => `[${l}]`).join("")}`);

  resolved.forEach((item, i) => {
    const effect = effectChain(item.region.style, item.strength, item.w, item.h);
    steps.push(
      `[${sourceLabels[i]}]crop=${item.w}:${item.h}:${item.xExpr}:${item.yExpr},${effect}[blur${i}]`,
    );
  });

  let current = "base";
  resolved.forEach((item, i) => {
    const next = i === resolved.length - 1 ? "vmosaic" : `ov${i}`;
    steps.push(
      `[${current}][blur${i}]overlay=x=${item.xExpr}:y=${item.yExpr}` +
        `:enable='between(t,${num(item.start, 3)},${num(item.end, 3)})'[${next}]`,
    );
    current = next;
  });

  return {
    filter: steps.join(";"),
    outputLabel: "vmosaic",
    appliedRegions: resolved.length,
  };
}
