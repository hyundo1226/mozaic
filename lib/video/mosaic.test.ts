import { describe, expect, it } from "vitest";

import {
  blockSizeFor,
  blurSigmaFor,
  buildMosaicGraph,
  pixelGrid,
  positionExpression,
} from "./mosaic";
import type { MosaicRegion } from "./types";

const FRAME = { width: 640, height: 360 };

function region(overrides: Partial<MosaicRegion> = {}): MosaicRegion {
  return {
    id: "r1",
    width: 0.2,
    height: 0.25,
    start: 0,
    end: 6,
    style: "pixelate",
    keyframes: [{ time: 0, x: 0.1, y: 0.1 }],
    ...overrides,
  };
}

describe("blockSizeFor", () => {
  it("강도가 셀수록 블록이 굵어진다", () => {
    const weak = blockSizeFor(10, 200);
    const strong = blockSizeFor(100, 200);
    expect(strong).toBeGreaterThan(weak);
  });

  it("블록은 최소 2픽셀이다", () => {
    expect(blockSizeFor(0, 4)).toBeGreaterThanOrEqual(2);
  });

  it("범위를 벗어난 강도는 잘라서 쓴다", () => {
    expect(blockSizeFor(-50, 200)).toBe(blockSizeFor(0, 200));
    expect(blockSizeFor(999, 200)).toBe(blockSizeFor(100, 200));
  });
});

describe("pixelGrid", () => {
  it("칸 수는 최소 1이다", () => {
    const grid = pixelGrid(100, 4, 4);
    expect(grid.cols).toBeGreaterThanOrEqual(1);
    expect(grid.rows).toBeGreaterThanOrEqual(1);
  });

  it("영역이 클수록 같은 강도에서도 칸 수가 늘지 않는다 (거칠기가 일정하다)", () => {
    const small = pixelGrid(60, 100, 100);
    const large = pixelGrid(60, 400, 400);
    expect(large.cols).toBe(small.cols);
  });
});

describe("blurSigmaFor", () => {
  it("강도에 비례해 커진다", () => {
    expect(blurSigmaFor(100, 200)).toBeGreaterThan(blurSigmaFor(20, 200));
  });
});

describe("positionExpression", () => {
  it("추적점이 하나면 상수를 쓴다", () => {
    const expr = positionExpression([{ time: 0, value: 64 }], 512);
    expect(expr).toBe("max(0\\,min(512\\,64))");
  });

  it("추적점이 여럿이면 구간별 선형 보간식이 된다", () => {
    const expr = positionExpression(
      [
        { time: 0, value: 0 },
        { time: 2, value: 100 },
      ],
      512,
    );
    expect(expr).toContain("if(lt(t\\,2)");
    expect(expr).toContain("*(t-0)/2");
    expect(expr).toContain("max(0\\,min(512\\,");
  });

  it("값이 줄어드는 구간은 뺄셈으로 적는다 (+- 같은 식이 나오지 않게)", () => {
    const expr = positionExpression(
      [
        { time: 0, value: 100 },
        { time: 2, value: 0 },
      ],
      512,
    );
    expect(expr).toContain("100-100*");
    expect(expr).not.toContain("+-");
  });

  it("빈 목록은 0으로 떨어진다", () => {
    expect(positionExpression([], 512)).toBe("0");
  });
});

describe("buildMosaicGraph", () => {
  it("영역이 없으면 그래프를 만들지 않는다", () => {
    const graph = buildMosaicGraph([], FRAME, 60, 6);
    expect(graph.filter).toBe("");
    expect(graph.outputLabel).toBeNull();
    expect(graph.appliedRegions).toBe(0);
  });

  it("영역 수만큼 split 하고 마지막 라벨을 vmosaic으로 끝낸다", () => {
    const graph = buildMosaicGraph([region(), region({ id: "r2" })], FRAME, 60, 6);
    expect(graph.filter).toContain("split=3[base][src0][src1]");
    expect(graph.filter.endsWith("[vmosaic]")).toBe(true);
    expect(graph.appliedRegions).toBe(2);
  });

  it("crop 크기는 짝수로 맞춘다 (yuv420p 제약)", () => {
    // 0.101 * 640 = 64.64 → 64, 0.077 * 360 = 27.7 → 26
    const graph = buildMosaicGraph(
      [region({ width: 0.101, height: 0.077 })],
      FRAME,
      60,
      6,
    );
    const match = /crop=(\d+):(\d+):/.exec(graph.filter);
    expect(match).not.toBeNull();
    expect(Number(match![1]) % 2).toBe(0);
    expect(Number(match![2]) % 2).toBe(0);
  });

  it("crop과 overlay가 같은 위치식을 쓴다", () => {
    const graph = buildMosaicGraph(
      [
        region({
          keyframes: [
            { time: 0, x: 0.1, y: 0.1 },
            { time: 3, x: 0.6, y: 0.5 },
          ],
        }),
      ],
      FRAME,
      60,
      6,
    );
    // 위치식에는 이스케이프되지 않은 콜론이 없으므로 콜론으로 안전하게 끊을 수 있다.
    const overlay = /overlay=x=([^:]+):y=([^:]+):enable=/.exec(graph.filter);
    expect(overlay).not.toBeNull();
    const [, xExpr, yExpr] = overlay!;
    // crop 한 번, overlay 한 번 — 두 곳에 똑같이 들어가야 잘라낸 자리에 다시 얹힌다.
    expect(graph.filter.split(xExpr).length - 1).toBe(2);
    expect(graph.filter.split(yExpr).length - 1).toBe(2);
    expect(graph.filter).toContain(`crop=128:90:${xExpr}:${yExpr},`);
  });

  it("너무 작은 영역은 버린다", () => {
    const graph = buildMosaicGraph([region({ width: 0.001, height: 0.001 })], FRAME, 60, 6);
    expect(graph.appliedRegions).toBe(0);
  });

  it("길이가 0에 가까운 구간은 버린다", () => {
    const graph = buildMosaicGraph([region({ start: 2, end: 2.001 })], FRAME, 60, 6);
    expect(graph.appliedRegions).toBe(0);
  });

  it("추적점이 없는 영역은 버린다", () => {
    const graph = buildMosaicGraph([region({ keyframes: [] })], FRAME, 60, 6);
    expect(graph.appliedRegions).toBe(0);
  });

  it("영역 시간은 영상 길이 안으로 자른다", () => {
    const graph = buildMosaicGraph([region({ start: -5, end: 999 })], FRAME, 60, 6);
    expect(graph.filter).toContain("enable='between(t,0,6)'");
  });

  it("스타일마다 다른 필터를 쓴다", () => {
    expect(buildMosaicGraph([region({ style: "blur" })], FRAME, 60, 6).filter).toContain("gblur=");
    expect(buildMosaicGraph([region({ style: "black" })], FRAME, 60, 6).filter).toContain("drawbox=");
    expect(buildMosaicGraph([region({ style: "pixelate" })], FRAME, 60, 6).filter).toContain(
      "flags=neighbor",
    );
  });

  it("영역별 강도가 전역 강도를 덮어쓴다", () => {
    const shared = buildMosaicGraph([region()], FRAME, 20, 6).filter;
    const overridden = buildMosaicGraph([region({ strength: 100 })], FRAME, 20, 6).filter;
    expect(overridden).not.toBe(shared);
  });
});
