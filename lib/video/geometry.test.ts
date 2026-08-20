import { describe, expect, it } from "vitest";

import {
  formatTime,
  hasKeyframeAt,
  isActiveAt,
  positionAt,
  removeKeyframe,
  shiftRegion,
  upsertKeyframe,
} from "./geometry";
import type { MosaicRegion } from "./types";

function region(overrides: Partial<MosaicRegion> = {}): MosaicRegion {
  return {
    id: "r1",
    width: 0.2,
    height: 0.2,
    start: 0,
    end: 10,
    style: "pixelate",
    keyframes: [{ time: 0, x: 0, y: 0 }],
    ...overrides,
  };
}

describe("positionAt", () => {
  it("추적점이 하나면 언제든 같은 위치를 준다", () => {
    const r = region({ keyframes: [{ time: 4, x: 0.3, y: 0.6 }] });
    expect(positionAt(r, 0)).toEqual({ x: 0.3, y: 0.6 });
    expect(positionAt(r, 4)).toEqual({ x: 0.3, y: 0.6 });
    expect(positionAt(r, 99)).toEqual({ x: 0.3, y: 0.6 });
  });

  it("추적점 사이를 선형으로 잇는다", () => {
    const r = region({
      keyframes: [
        { time: 0, x: 0, y: 0 },
        { time: 4, x: 0.4, y: 0.8 },
      ],
    });
    expect(positionAt(r, 2)).toEqual({ x: 0.2, y: 0.4 });
    expect(positionAt(r, 1)).toEqual({ x: 0.1, y: 0.2 });
  });

  it("양 끝 바깥에서는 가장 가까운 추적점에 고정된다", () => {
    const r = region({
      keyframes: [
        { time: 2, x: 0.1, y: 0.1 },
        { time: 4, x: 0.5, y: 0.5 },
      ],
    });
    expect(positionAt(r, 0)).toEqual({ x: 0.1, y: 0.1 });
    expect(positionAt(r, 10)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("추적점 순서가 뒤섞여 들어와도 시간순으로 해석한다", () => {
    const r = region({
      keyframes: [
        { time: 4, x: 0.4, y: 0 },
        { time: 0, x: 0, y: 0 },
      ],
    });
    expect(positionAt(r, 2)).toEqual({ x: 0.2, y: 0 });
  });
});

describe("isActiveAt", () => {
  it("구간 안에서만 켜진다", () => {
    const r = region({ start: 2, end: 5 });
    expect(isActiveAt(r, 1.9)).toBe(false);
    expect(isActiveAt(r, 2)).toBe(true);
    expect(isActiveAt(r, 5)).toBe(true);
    expect(isActiveAt(r, 5.1)).toBe(false);
  });
});

describe("upsertKeyframe", () => {
  it("같은 시각의 추적점은 새로 만들지 않고 옮긴다", () => {
    const r = region({ keyframes: [{ time: 3, x: 0.1, y: 0.1 }] });
    const next = upsertKeyframe(r, 3.02, { x: 0.5, y: 0.5 });
    expect(next.keyframes).toHaveLength(1);
    expect(next.keyframes[0]).toMatchObject({ time: 3, x: 0.5, y: 0.5 });
  });

  it("새 시각이면 추적점을 늘리고 시간순으로 정렬한다", () => {
    const r = region({ keyframes: [{ time: 5, x: 0.5, y: 0.5 }] });
    const next = upsertKeyframe(r, 1, { x: 0.1, y: 0.2 });
    expect(next.keyframes.map((k) => k.time)).toEqual([1, 5]);
  });

  it("화면 밖 좌표는 0~1로 잘라 넣는다", () => {
    const next = upsertKeyframe(region(), 0, { x: 1.4, y: -0.3 });
    expect(next.keyframes[0]).toMatchObject({ x: 1, y: 0 });
  });
});

describe("removeKeyframe", () => {
  it("마지막 하나는 지우지 않는다", () => {
    const r = region({ keyframes: [{ time: 0, x: 0, y: 0 }] });
    expect(removeKeyframe(r, 0)).toBe(r);
  });

  it("해당 시각의 추적점만 지운다", () => {
    const r = region({
      keyframes: [
        { time: 0, x: 0, y: 0 },
        { time: 2, x: 0.2, y: 0.2 },
      ],
    });
    expect(removeKeyframe(r, 2).keyframes.map((k) => k.time)).toEqual([0]);
  });
});

describe("hasKeyframeAt", () => {
  it("허용 오차 안이면 있다고 본다", () => {
    const r = region({ keyframes: [{ time: 3, x: 0, y: 0 }] });
    expect(hasKeyframeAt(r, 3.04)).toBe(true);
    expect(hasKeyframeAt(r, 3.4)).toBe(false);
  });
});

describe("shiftRegion", () => {
  it("모든 추적점을 같은 만큼 옮기고 화면 안에 가둔다", () => {
    const r = region({
      keyframes: [
        { time: 0, x: 0.1, y: 0.9 },
        { time: 1, x: 0.5, y: 0.5 },
      ],
    });
    const next = shiftRegion(r, 0.1, 0.2);
    expect(next.keyframes[0]).toMatchObject({ x: 0.2, y: 1 });
    expect(next.keyframes[1]).toMatchObject({ x: 0.6, y: 0.7 });
  });
});

describe("formatTime", () => {
  it("분:초.십분의일 로 적는다", () => {
    expect(formatTime(0)).toBe("0:00.0");
    expect(formatTime(65.42)).toBe("1:05.4");
    expect(formatTime(65.42, false)).toBe("1:05");
  });
});
