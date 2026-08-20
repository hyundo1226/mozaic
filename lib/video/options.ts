/**
 * 클라이언트가 보낸 처리 옵션을 검증하고 정규화한다.
 *
 * 값이 조금 어긋난 정도(범위를 넘은 슬라이더, 뒤집힌 시간 구간)는 잘라서 받아들이고,
 * 구조 자체가 잘못된 요청만 거절한다.
 */

import { DEFAULT_STRENGTH, MAX_STRENGTH, MIN_STRENGTH } from "./mosaic";
import {
  DEFAULT_FONT_SCALE,
  DEFAULT_MAX_CHARS_PER_LINE,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  SUBTITLE_STYLES,
} from "./subtitle";
import type {
  JobOptions,
  Keyframe,
  MosaicRegion,
  MosaicStyle,
  SubtitleStyleId,
  VideoMeta,
  VoicePresetId,
} from "./types";
import {
  DEFAULT_INTENSITY,
  MAX_INTENSITY,
  MIN_INTENSITY,
  VOICE_PRESETS,
} from "./voice";

export class OptionsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OptionsError";
  }
}

/** 한 영상에 붙일 수 있는 영역 수 상한. filtergraph가 지나치게 길어지는 것을 막는다. */
export const MAX_REGIONS = 12;
/** 영역 하나에 붙일 수 있는 추적점 수 상한. */
export const MAX_KEYFRAMES = 40;

const MOSAIC_STYLES: MosaicStyle[] = ["pixelate", "blur", "black"];
const VOICE_IDS = new Set<string>(VOICE_PRESETS.map((p) => p.id));
const SUBTITLE_IDS = new Set<string>(SUBTITLE_STYLES.map((s) => s.id));

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new OptionsError(`${label} 형식이 올바르지 않습니다.`);
  }
  return value as Record<string, unknown>;
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeKeyframes(raw: unknown, duration: number): Keyframe[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new OptionsError("영역에는 추적점이 하나 이상 있어야 합니다.");
  }
  if (raw.length > MAX_KEYFRAMES) {
    throw new OptionsError(`추적점은 영역당 ${MAX_KEYFRAMES}개까지만 넣을 수 있습니다.`);
  }

  const frames = raw.map((item) => {
    const kf = asRecord(item, "추적점");
    return {
      time: clamp(num(kf.time, 0), 0, Math.max(duration, 0)),
      x: clamp(num(kf.x, 0), 0, 1),
      y: clamp(num(kf.y, 0), 0, 1),
    } satisfies Keyframe;
  });

  frames.sort((a, b) => a.time - b.time);
  return frames;
}

function normalizeRegion(raw: unknown, index: number, video: VideoMeta): MosaicRegion {
  const region = asRecord(raw, `${index + 1}번 영역`);
  const width = clamp(num(region.width, 0), 0, 1);
  const height = clamp(num(region.height, 0), 0, 1);

  const rawStart = num(region.start, 0);
  const rawEnd = num(region.end, video.duration);
  const start = clamp(Math.min(rawStart, rawEnd), 0, video.duration);
  const end = clamp(Math.max(rawStart, rawEnd), 0, video.duration);

  const style = MOSAIC_STYLES.includes(region.style as MosaicStyle)
    ? (region.style as MosaicStyle)
    : "pixelate";

  const strength =
    region.strength === undefined || region.strength === null
      ? undefined
      : clamp(num(region.strength, DEFAULT_STRENGTH), MIN_STRENGTH, MAX_STRENGTH);

  return {
    id: typeof region.id === "string" && region.id ? region.id : `region-${index + 1}`,
    label: typeof region.label === "string" ? region.label : undefined,
    width,
    height,
    start,
    end,
    style,
    strength,
    keyframes: normalizeKeyframes(region.keyframes, video.duration),
  };
}

/** 요청 본문(JSON)을 처리 가능한 옵션으로 바꾼다. */
export function normalizeJobOptions(raw: unknown, video: VideoMeta): JobOptions {
  const body = asRecord(raw, "요청");

  const mosaicRaw = asRecord(body.mosaic ?? {}, "모자이크 설정");
  const regionsRaw = Array.isArray(mosaicRaw.regions) ? mosaicRaw.regions : [];
  if (regionsRaw.length > MAX_REGIONS) {
    throw new OptionsError(`모자이크 영역은 ${MAX_REGIONS}개까지만 지정할 수 있습니다.`);
  }

  const voiceRaw = asRecord(body.voice ?? {}, "음성 변조 설정");
  const subtitleRaw = asRecord(body.subtitle ?? {}, "자막 설정");

  const previewRaw = num(body.previewSeconds, 0);
  const previewSeconds =
    previewRaw > 0 ? clamp(previewRaw, 3, Math.max(3, video.duration)) : undefined;

  return {
    mosaic: {
      strength: clamp(num(mosaicRaw.strength, DEFAULT_STRENGTH), MIN_STRENGTH, MAX_STRENGTH),
      regions: regionsRaw.map((region, index) => normalizeRegion(region, index, video)),
    },
    voice: {
      preset: VOICE_IDS.has(voiceRaw.preset as string)
        ? (voiceRaw.preset as VoicePresetId)
        : "none",
      intensity: clamp(num(voiceRaw.intensity, DEFAULT_INTENSITY), MIN_INTENSITY, MAX_INTENSITY),
    },
    subtitle: {
      enabled: subtitleRaw.enabled === true && video.hasAudio,
      style: SUBTITLE_IDS.has(subtitleRaw.style as string)
        ? (subtitleRaw.style as SubtitleStyleId)
        : "geuari",
      fontScale: clamp(num(subtitleRaw.fontScale, DEFAULT_FONT_SCALE), MIN_FONT_SCALE, MAX_FONT_SCALE),
      language:
        typeof subtitleRaw.language === "string" && /^[a-z]{2}$|^auto$/.test(subtitleRaw.language)
          ? subtitleRaw.language
          : "ko",
      maxCharsPerLine: Math.round(
        clamp(num(subtitleRaw.maxCharsPerLine, DEFAULT_MAX_CHARS_PER_LINE), 8, 40),
      ),
    },
    previewSeconds,
  };
}
