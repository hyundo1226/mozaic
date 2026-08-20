/**
 * 영역 좌표 계산.
 *
 * 서버는 키프레임을 ffmpeg 표현식으로 펼쳐서 쓰고, 편집기는 화면에 박스를 그리려고 같은
 * 값을 필요로 한다. 두 곳이 어긋나면 미리보기와 결과물이 달라지므로 보간 규칙은 여기 한
 * 군데에만 둔다: 첫 추적점 이전과 마지막 이후는 고정, 사이는 선형 보간.
 */

import type { Keyframe, MosaicRegion } from "./types";

/** 같은 시각으로 볼 추적점 사이의 허용 오차(초). */
export const KEYFRAME_EPSILON = 0.05;

export interface Point {
  x: number;
  y: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function sortKeyframes(keyframes: Keyframe[]): Keyframe[] {
  return [...keyframes].sort((a, b) => a.time - b.time);
}

/** 주어진 시각에 영역이 놓이는 위치(정규화 좌표). */
export function positionAt(region: MosaicRegion, time: number): Point {
  const frames = sortKeyframes(region.keyframes);
  if (frames.length === 0) return { x: 0, y: 0 };

  const first = frames[0];
  if (time <= first.time) return { x: first.x, y: first.y };

  const last = frames[frames.length - 1];
  if (time >= last.time) return { x: last.x, y: last.y };

  for (let i = 0; i < frames.length - 1; i += 1) {
    const a = frames[i];
    const b = frames[i + 1];
    if (time > b.time) continue;
    const span = b.time - a.time;
    if (span <= 0) return { x: b.x, y: b.y };
    const ratio = (time - a.time) / span;
    return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
  }

  return { x: last.x, y: last.y };
}

/** 이 시각에 모자이크가 켜져 있는지. */
export function isActiveAt(region: MosaicRegion, time: number): boolean {
  return time >= region.start && time <= region.end;
}

/**
 * 해당 시각의 추적점을 새 위치로 바꾼다. 그 시각에 추적점이 없으면 새로 만든다.
 * 편집기에서 시간을 옮긴 뒤 박스를 끌면 자동으로 추적점이 찍히는 동작이다.
 */
export function upsertKeyframe(
  region: MosaicRegion,
  time: number,
  point: Point,
): MosaicRegion {
  const x = clamp01(point.x);
  const y = clamp01(point.y);
  const existingIndex = region.keyframes.findIndex(
    (kf) => Math.abs(kf.time - time) <= KEYFRAME_EPSILON,
  );

  const keyframes =
    existingIndex >= 0
      ? region.keyframes.map((kf, i) => (i === existingIndex ? { ...kf, x, y } : kf))
      : [...region.keyframes, { time, x, y }];

  return { ...region, keyframes: sortKeyframes(keyframes) };
}

/** 추적점을 지운다. 마지막 하나는 남긴다 — 영역에는 위치가 있어야 하기 때문. */
export function removeKeyframe(region: MosaicRegion, time: number): MosaicRegion {
  if (region.keyframes.length <= 1) return region;
  const keyframes = region.keyframes.filter(
    (kf) => Math.abs(kf.time - time) > KEYFRAME_EPSILON,
  );
  if (keyframes.length === 0 || keyframes.length === region.keyframes.length) return region;
  return { ...region, keyframes: sortKeyframes(keyframes) };
}

/** 해당 시각에 추적점이 찍혀 있는지. */
export function hasKeyframeAt(region: MosaicRegion, time: number): boolean {
  return region.keyframes.some((kf) => Math.abs(kf.time - time) <= KEYFRAME_EPSILON);
}

/** 영역 전체를 옮긴다. 모든 추적점이 같은 만큼 이동한다. */
export function shiftRegion(region: MosaicRegion, dx: number, dy: number): MosaicRegion {
  return {
    ...region,
    keyframes: region.keyframes.map((kf) => ({
      ...kf,
      x: clamp01(kf.x + dx),
      y: clamp01(kf.y + dy),
    })),
  };
}

/** 초를 `1:23.4` 형태로. 편집기 눈금과 목록에서 쓴다. */
export function formatTime(seconds: number, withTenths = true): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const base = `${m}:${String(s).padStart(2, "0")}`;
  if (!withTenths) return base;
  return `${base}.${Math.floor((safe - Math.floor(safe)) * 10)}`;
}
