import { describe, expect, it } from "vitest";

import { MAX_KEYFRAMES, MAX_REGIONS, normalizeJobOptions, OptionsError } from "./options";
import type { VideoMeta } from "./types";

const VIDEO: VideoMeta = {
  id: "abcdef123456",
  filename: "clip.mp4",
  duration: 60,
  width: 1920,
  height: 1080,
  fps: 30,
  hasAudio: true,
  sizeBytes: 1024,
  webPlayable: true,
  mimeType: "video/mp4",
};

const SILENT: VideoMeta = { ...VIDEO, hasAudio: false };

function regionBody(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    width: 0.2,
    height: 0.2,
    start: 1,
    end: 5,
    style: "pixelate",
    keyframes: [{ time: 1, x: 0.1, y: 0.1 }],
    ...overrides,
  };
}

describe("normalizeJobOptions", () => {
  it("빈 요청에도 안전한 기본값을 채운다", () => {
    const options = normalizeJobOptions({}, VIDEO);
    expect(options.mosaic.regions).toEqual([]);
    expect(options.voice.preset).toBe("none");
    expect(options.subtitle.enabled).toBe(false);
    expect(options.previewSeconds).toBeUndefined();
  });

  it("슬라이더 값을 유효 범위로 자른다", () => {
    const options = normalizeJobOptions(
      {
        mosaic: { strength: 500 },
        voice: { preset: "robot", intensity: -20 },
        subtitle: { enabled: true, fontScale: 9, maxCharsPerLine: 999 },
      },
      VIDEO,
    );
    expect(options.mosaic.strength).toBe(100);
    expect(options.voice.intensity).toBe(20);
    expect(options.subtitle.fontScale).toBe(1.8);
    expect(options.subtitle.maxCharsPerLine).toBe(40);
  });

  it("모르는 프리셋과 스타일은 기본값으로 되돌린다", () => {
    const options = normalizeJobOptions(
      {
        voice: { preset: "wat" },
        subtitle: { enabled: true, style: "wat", language: "klingon" },
        mosaic: { regions: [regionBody({ style: "wat" })] },
      },
      VIDEO,
    );
    expect(options.voice.preset).toBe("none");
    expect(options.subtitle.style).toBe("geuari");
    expect(options.subtitle.language).toBe("ko");
    expect(options.mosaic.regions[0].style).toBe("pixelate");
  });

  it("뒤집힌 시간 구간을 바로잡는다", () => {
    const options = normalizeJobOptions(
      { mosaic: { regions: [regionBody({ start: 9, end: 2 })] } },
      VIDEO,
    );
    expect(options.mosaic.regions[0].start).toBe(2);
    expect(options.mosaic.regions[0].end).toBe(9);
  });

  it("영상 길이를 넘는 시간은 잘라낸다", () => {
    const options = normalizeJobOptions(
      { mosaic: { regions: [regionBody({ start: -10, end: 9999 })] } },
      VIDEO,
    );
    expect(options.mosaic.regions[0].start).toBe(0);
    expect(options.mosaic.regions[0].end).toBe(60);
  });

  it("추적점을 시간순으로 정렬한다", () => {
    const options = normalizeJobOptions(
      {
        mosaic: {
          regions: [
            regionBody({
              keyframes: [
                { time: 5, x: 0.5, y: 0.5 },
                { time: 1, x: 0.1, y: 0.1 },
              ],
            }),
          ],
        },
      },
      VIDEO,
    );
    expect(options.mosaic.regions[0].keyframes.map((k) => k.time)).toEqual([1, 5]);
  });

  it("오디오가 없으면 자막을 켤 수 없다", () => {
    const options = normalizeJobOptions({ subtitle: { enabled: true } }, SILENT);
    expect(options.subtitle.enabled).toBe(false);
  });

  it("미리보기 길이는 3초 이상 영상 길이 이하로 맞춘다", () => {
    expect(normalizeJobOptions({ previewSeconds: 1 }, VIDEO).previewSeconds).toBe(3);
    expect(normalizeJobOptions({ previewSeconds: 999 }, VIDEO).previewSeconds).toBe(60);
    expect(normalizeJobOptions({ previewSeconds: 0 }, VIDEO).previewSeconds).toBeUndefined();
  });

  it("영역 수가 상한을 넘으면 거절한다", () => {
    const regions = Array.from({ length: MAX_REGIONS + 1 }, () => regionBody());
    expect(() => normalizeJobOptions({ mosaic: { regions } }, VIDEO)).toThrow(OptionsError);
  });

  it("추적점 수가 상한을 넘으면 거절한다", () => {
    const keyframes = Array.from({ length: MAX_KEYFRAMES + 1 }, (_, i) => ({
      time: i,
      x: 0,
      y: 0,
    }));
    expect(() =>
      normalizeJobOptions({ mosaic: { regions: [regionBody({ keyframes })] } }, VIDEO),
    ).toThrow(OptionsError);
  });

  it("추적점이 없는 영역은 거절한다", () => {
    expect(() =>
      normalizeJobOptions({ mosaic: { regions: [regionBody({ keyframes: [] })] } }, VIDEO),
    ).toThrow(OptionsError);
  });

  it("모양이 잘못된 요청은 거절한다", () => {
    expect(() => normalizeJobOptions("nope", VIDEO)).toThrow(OptionsError);
    expect(() => normalizeJobOptions({ voice: 3 }, VIDEO)).toThrow(OptionsError);
  });

  it("영역별 강도는 지정했을 때만 살아남는다", () => {
    const options = normalizeJobOptions(
      {
        mosaic: {
          regions: [regionBody(), regionBody({ id: "r2", strength: 120 })],
        },
      },
      VIDEO,
    );
    expect(options.mosaic.regions[0].strength).toBeUndefined();
    expect(options.mosaic.regions[1].strength).toBe(100);
  });
});
