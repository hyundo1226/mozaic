import { describe, expect, it } from "vitest";

import {
  AUDIO_SAMPLE_RATE,
  buildVoiceFilterChain,
  getVoicePreset,
  pitchFilters,
  VOICE_PRESETS,
  VOICE_PRESET_INFO,
} from "./voice";

const WITH_RUBBERBAND = { rubberband: true };
const WITHOUT_RUBBERBAND = { rubberband: false };

describe("pitchFilters", () => {
  it("변화가 없으면 필터를 걸지 않는다", () => {
    expect(pitchFilters(1, WITH_RUBBERBAND)).toEqual([]);
    expect(pitchFilters(1.001, WITH_RUBBERBAND)).toEqual([]);
  });

  it("rubberband가 있으면 포먼트 옵션을 붙여 쓴다", () => {
    expect(pitchFilters(0.8, WITH_RUBBERBAND, true)[0]).toBe(
      "rubberband=pitch=0.8:formant=preserved:pitchq=quality",
    );
    expect(pitchFilters(0.8, WITH_RUBBERBAND, false)[0]).toBe(
      "rubberband=pitch=0.8:formant=shifted:pitchq=quality",
    );
  });

  it("rubberband가 없으면 asetrate와 atempo로 대신한다", () => {
    const chain = pitchFilters(1.5, WITHOUT_RUBBERBAND);
    expect(chain[0]).toBe(`asetrate=${Math.round(AUDIO_SAMPLE_RATE * 1.5)}`);
    expect(chain[1]).toBe(`aresample=${AUDIO_SAMPLE_RATE}`);
    expect(chain.slice(2).every((f) => f.startsWith("atempo="))).toBe(true);
  });

  it("대체 경로의 atempo는 항상 0.5~2.0 범위 안에 있다", () => {
    for (const ratio of [0.35, 0.5, 0.75, 1.4, 2.2, 2.9]) {
      const tempos = pitchFilters(ratio, WITHOUT_RUBBERBAND)
        .filter((f) => f.startsWith("atempo="))
        .map((f) => Number(f.split("=")[1]));
      for (const tempo of tempos) {
        expect(tempo).toBeGreaterThanOrEqual(0.5);
        expect(tempo).toBeLessThanOrEqual(2);
      }
      // 곱하면 원래 되돌리려던 배율에 수렴해야 길이가 유지된다.
      const product = tempos.reduce((acc, value) => acc * value, 1);
      const expected = 1 / Math.min(3, Math.max(0.3, ratio));
      expect(product).toBeCloseTo(expected, 2);
    }
  });

  it("극단적인 배율은 안전 범위로 자른다", () => {
    expect(pitchFilters(50, WITH_RUBBERBAND)[0]).toContain("pitch=3");
    expect(pitchFilters(0.01, WITH_RUBBERBAND)[0]).toContain("pitch=0.3");
  });
});

describe("buildVoiceFilterChain", () => {
  it("원본 유지는 빈 체인이다", () => {
    expect(buildVoiceFilterChain("none", 100, WITH_RUBBERBAND)).toBe("");
  });

  it("모르는 프리셋은 원본 유지로 떨어진다", () => {
    // @ts-expect-error 잘못된 값이 들어오는 상황을 흉내낸다
    expect(buildVoiceFilterChain("nope", 100, WITH_RUBBERBAND)).toBe("");
  });

  it("강도를 낮추면 피치 변화가 원본에 가까워진다", () => {
    const soft = buildVoiceFilterChain("informant-low", 20, WITH_RUBBERBAND);
    const hard = buildVoiceFilterChain("informant-low", 100, WITH_RUBBERBAND);
    const pitchOf = (chain: string) => Number(/pitch=([\d.]+)/.exec(chain)![1]);
    expect(pitchOf(soft)).toBeGreaterThan(pitchOf(hard));
    expect(pitchOf(soft)).toBeLessThan(1);
  });

  it("강도는 20~150으로 잘린다", () => {
    expect(buildVoiceFilterChain("informant-low", -100, WITH_RUBBERBAND)).toBe(
      buildVoiceFilterChain("informant-low", 20, WITH_RUBBERBAND),
    );
    expect(buildVoiceFilterChain("informant-low", 9999, WITH_RUBBERBAND)).toBe(
      buildVoiceFilterChain("informant-low", 150, WITH_RUBBERBAND),
    );
  });
});

describe("프리셋 전체", () => {
  it("id가 겹치지 않는다", () => {
    const ids = VOICE_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("UI용 목록은 build 없이 직렬화된다", () => {
    expect(VOICE_PRESET_INFO).toHaveLength(VOICE_PRESETS.length);
    expect(JSON.parse(JSON.stringify(VOICE_PRESET_INFO))).toEqual(VOICE_PRESET_INFO);
  });

  it("어떤 강도에서도 ffmpeg 파라미터가 유효 범위를 벗어나지 않는다", () => {
    const bounds: Array<[RegExp, number, number]> = [
      [/(?:^|,)highpass=f=([\d.]+)/g, 20, 20_000],
      [/(?:^|,)lowpass=f=([\d.]+)/g, 20, 20_000],
      [/acrusher=bits=([\d.]+)/g, 1, 64],
      [/tremolo=f=([\d.]+)/g, 0.1, 20_000],
      [/vibrato=f=([\d.]+)/g, 0.1, 20_000],
      [/:d=([\d.]+)/g, 0, 1],
      [/:mix=([\d.]+)/g, 0, 1],
      [/ratio=([\d.]+)/g, 1, 20],
    ];

    for (const preset of VOICE_PRESETS) {
      for (const intensity of [20, 50, 100, 130, 150]) {
        const chain = buildVoiceFilterChain(preset.id, intensity, WITH_RUBBERBAND);
        for (const [pattern, min, max] of bounds) {
          for (const match of chain.matchAll(pattern)) {
            const value = Number(match[1]);
            expect(
              value,
              `${preset.id}@${intensity} → ${match[0]}`,
            ).toBeGreaterThanOrEqual(min);
            expect(value, `${preset.id}@${intensity} → ${match[0]}`).toBeLessThanOrEqual(max);
          }
        }
      }
    }
  });

  it("rubberband가 없는 빌드에서도 모든 프리셋이 체인을 만든다", () => {
    for (const preset of VOICE_PRESETS) {
      const chain = buildVoiceFilterChain(preset.id, 100, WITHOUT_RUBBERBAND);
      expect(chain).not.toContain("rubberband");
      if (preset.id !== "none") expect(chain.length).toBeGreaterThan(0);
    }
  });
});

describe("getVoicePreset", () => {
  it("없는 id는 원본 유지로 떨어진다", () => {
    // @ts-expect-error 잘못된 값이 들어오는 상황을 흉내낸다
    expect(getVoicePreset("nope").id).toBe("none");
  });
});
