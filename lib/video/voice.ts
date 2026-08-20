/**
 * 음성 변조 프리셋.
 *
 * 각 프리셋은 ffmpeg 오디오 필터 체인을 만들어낸다. 강도(intensity)는 퍼센트로,
 * 100이 프리셋의 기본값이고 그보다 낮추면 원본에 가까워진다.
 */

import type { VoicePresetId } from "./types";

/** 파이프라인이 오디오를 항상 이 샘플레이트로 맞춘다. asetrate 대체 경로에서 필요하다. */
export const AUDIO_SAMPLE_RATE = 48_000;

export const MIN_INTENSITY = 20;
export const MAX_INTENSITY = 150;
export const DEFAULT_INTENSITY = 100;

export interface VoicePreset {
  id: VoicePresetId;
  label: string;
  /** UI에 한 줄로 보여줄 설명. */
  description: string;
  /** 강도 슬라이더를 쓸 수 있는지. `none`만 false. */
  adjustable: boolean;
  /**
   * 필터 체인을 만든다.
   * @param k 강도 계수. 1이 프리셋 기본값.
   * @param caps 현재 ffmpeg 빌드가 가진 기능.
   */
  build: (k: number, caps: FilterCaps) => string[];
}

export interface FilterCaps {
  /** rubberband 필터 사용 가능 여부. 없으면 asetrate+atempo로 대체한다. */
  rubberband: boolean;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** 소수점 자릿수를 줄여 필터 문자열이 길어지지 않게 한다. */
const n = (value: number, digits = 3) => Number(value.toFixed(digits)).toString();

/**
 * 피치를 `ratio`배로 옮긴다. 1보다 크면 높아지고 작으면 낮아진다.
 *
 * rubberband가 있으면 길이를 유지한 채 피치만 바꾼다. `preserveFormant`가 true면
 * 성대 특성(포먼트)을 유지해 "같은 사람이 톤만 바꾼" 소리가 나고, false면 포먼트도 함께
 * 옮겨져 헬륨/괴물 같은 과장된 소리가 난다.
 *
 * rubberband가 없는 빌드에서는 asetrate로 재생 속도를 바꾼 뒤 atempo로 길이를 되돌린다.
 * 이 경로는 포먼트가 항상 함께 이동한다.
 */
export function pitchFilters(
  ratio: number,
  caps: FilterCaps,
  preserveFormant = true,
): string[] {
  const safe = clamp(ratio, 0.3, 3);
  if (Math.abs(safe - 1) < 0.005) return [];

  if (caps.rubberband) {
    const formant = preserveFormant ? "preserved" : "shifted";
    return [`rubberband=pitch=${n(safe)}:formant=${formant}:pitchq=quality`];
  }

  // atempo는 한 번에 0.5~2.0배만 처리한다. 벗어나면 여러 번 나눠 건다.
  const chain = [`asetrate=${Math.round(AUDIO_SAMPLE_RATE * safe)}`, `aresample=${AUDIO_SAMPLE_RATE}`];
  let remaining = 1 / safe;
  while (remaining < 0.5 || remaining > 2) {
    const step = remaining < 0.5 ? 0.5 : 2;
    chain.push(`atempo=${step}`);
    remaining /= step;
  }
  if (Math.abs(remaining - 1) > 0.005) chain.push(`atempo=${n(remaining, 4)}`);
  return chain;
}

/** 원본을 1로 두고 강도만큼 섞은 값. 예: lerp(1, 0.78, k) */
const lerp = (from: number, to: number, k: number) => from + (to - from) * k;

/**
 * `lerp`와 같지만 결과를 필터가 받아들이는 범위 안으로 자른다.
 * 강도 150%처럼 기본값을 넘겨 쓰면 보간 결과가 유효 범위를 벗어날 수 있다.
 */
const lerpIn = (from: number, to: number, k: number, min: number, max: number) =>
  clamp(lerp(from, to, k), min, max);

/** 0~1 범위를 요구하는 파라미터(depth, mix 등)용. */
const unit = (from: number, to: number, k: number) => n(lerpIn(from, to, k, 0, 1), 3);

/** 사람이 들을 수 있는 대역 안으로 자른 주파수(정수 Hz). */
const hz = (from: number, to: number, k: number) => Math.round(lerpIn(from, to, k, 20, 20_000));

export const VOICE_PRESETS: VoicePreset[] = [
  {
    id: "none",
    label: "원본 유지",
    description: "목소리를 그대로 둡니다.",
    adjustable: false,
    build: () => [],
  },
  {
    id: "informant-low",
    label: "제보자 A (저음)",
    description: "시사 프로그램에서 가장 흔한 톤. 목소리를 낮추되 말투는 알아듣기 쉽게 남깁니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 0.74, k), caps, true),
      `highpass=f=${hz(20, 90, k)}`,
      `lowpass=f=${hz(20_000, 7_000, k)}`,
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "informant-high",
    label: "제보자 B (고음)",
    description: "톤을 올려 다른 사람처럼 들리게 합니다. 저음 제보자와 번갈아 쓰기 좋습니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 1.45, k), caps, true),
      `highpass=f=${hz(20, 140, k)}`,
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "deep",
    label: "중저음",
    description: "성우처럼 두툼하게 깔리는 목소리. 저음을 함께 키웁니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 0.85, k), caps, false),
      `bass=g=${n(lerpIn(0, 6, k, -20, 20), 2)}:f=110:w=0.6`,
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "bright",
    label: "밝은 톤",
    description: "톤을 살짝 올리고 고음을 살려 젊고 가벼운 목소리로 바꿉니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 1.22, k), caps, true),
      `treble=g=${n(lerpIn(0, 4, k, -20, 20), 2)}:f=6000:w=0.5`,
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "robot",
    label: "로봇",
    description: "금속성 링모듈레이션과 비트 감소로 기계음을 만듭니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 0.92, k), caps, false),
      `tremolo=f=${n(lerpIn(5, 42, k, 0.1, 20_000), 2)}:d=${unit(0, 0.85, k)}`,
      `acrusher=bits=${n(lerpIn(16, 5, k, 1, 64), 2)}:mode=log:aa=1:mix=${unit(0, 1, k)}`,
      "aphaser=type=t:speed=0.6:decay=0.4",
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "monster",
    label: "괴물",
    description: "아주 낮게 끌어내리고 울림을 더합니다. 강한 익명화가 필요할 때.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 0.55, k), caps, false),
      `tremolo=f=${n(lerpIn(3, 7, k, 0.1, 20_000), 2)}:d=${unit(0, 0.4, k)}`,
      `aecho=0.8:0.85:${Math.round(lerpIn(5, 45, k, 1, 90_000))}:${unit(0.02, 0.35, k)}`,
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "telephone",
    label: "전화 제보",
    description: "통화 대역만 남겨 수화기 너머 목소리처럼 만듭니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 0.94, k), caps, true),
      `highpass=f=${hz(80, 420, k)}`,
      `lowpass=f=${hz(12_000, 3_000, k)}`,
      `acompressor=threshold=0.1:ratio=${n(lerpIn(2, 6, k, 1, 20), 2)}:attack=5:release=120`,
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "helium",
    label: "헬륨",
    description: "포먼트까지 함께 올려 만화 같은 목소리를 만듭니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 1.7, k), caps, false),
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "ghost",
    label: "유령",
    description: "낮은 톤에 코러스와 잔향을 얹어 겹쳐 들리게 합니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 0.7, k), caps, false),
      "chorus=0.6:0.9:50|60|75:0.4|0.32|0.3:0.25|0.4|0.3:2|2.3|1.3",
      `aecho=0.8:0.8:${Math.round(lerpIn(10, 120, k, 1, 90_000))}:${unit(0.02, 0.45, k)}`,
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "wobble",
    label: "흔들림 변조",
    description: "피치를 계속 흔들어 원래 목소리를 되돌리기 어렵게 만듭니다.",
    adjustable: true,
    build: (k, caps) => [
      ...pitchFilters(lerp(1, 0.88, k), caps, true),
      `vibrato=f=${n(lerpIn(1, 7.5, k, 0.1, 20_000), 2)}:d=${unit(0, 0.7, k)}`,
      `tremolo=f=${n(lerpIn(1, 4, k, 0.1, 20_000), 2)}:d=${unit(0, 0.25, k)}`,
      "alimiter=limit=0.95",
    ],
  },
  {
    id: "radio",
    label: "무전기",
    description: "좁은 대역과 거친 왜곡으로 무전 교신처럼 들리게 합니다.",
    adjustable: true,
    // 무전기는 피치를 건드리지 않는다. 대역 제한과 왜곡만으로 충분히 달라진다.
    build: (k) => [
      `highpass=f=${hz(100, 500, k)}`,
      `lowpass=f=${hz(11_000, 2_600, k)}`,
      `acrusher=bits=${n(lerpIn(16, 7, k, 1, 64), 2)}:mode=log:aa=1:mix=${unit(0, 0.8, k)}`,
      `acompressor=threshold=0.08:ratio=${n(lerpIn(2, 8, k, 1, 20), 2)}:attack=3:release=90`,
      "alimiter=limit=0.95",
    ],
  },
];

const PRESET_BY_ID = new Map(VOICE_PRESETS.map((preset) => [preset.id, preset]));

export function getVoicePreset(id: VoicePresetId): VoicePreset {
  return PRESET_BY_ID.get(id) ?? PRESET_BY_ID.get("none")!;
}

/**
 * 프리셋과 강도로부터 완성된 오디오 필터 체인 문자열을 만든다.
 * 변조가 필요 없으면 빈 문자열을 돌려준다.
 */
export function buildVoiceFilterChain(
  presetId: VoicePresetId,
  intensity: number,
  caps: FilterCaps,
): string {
  const preset = getVoicePreset(presetId);
  const k = preset.adjustable
    ? clamp(intensity, MIN_INTENSITY, MAX_INTENSITY) / 100
    : 1;
  return preset.build(k, caps).filter(Boolean).join(",");
}

/** UI에서 쓸 수 있도록 build를 뺀 직렬화 가능한 목록. */
export const VOICE_PRESET_INFO = VOICE_PRESETS.map(({ id, label, description, adjustable }) => ({
  id,
  label,
  description,
  adjustable,
}));

export type VoicePresetInfo = (typeof VOICE_PRESET_INFO)[number];
