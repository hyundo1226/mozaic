import { describe, expect, it } from "vitest";

import { buildRenderGraph, escapeFilterPath } from "./pipeline";

describe("escapeFilterPath", () => {
  it("filtergraph에서 뜻을 갖는 문자를 모두 막는다", () => {
    expect(escapeFilterPath("/tmp/a:b,c[d]e;f/subs.ass")).toBe(
      "/tmp/a\\:b\\,c\\[d\\]e\\;f/subs.ass",
    );
  });

  it("역슬래시를 먼저 처리해 이중 이스케이프가 되지 않게 한다", () => {
    expect(escapeFilterPath("a\\b")).toBe("a\\\\b");
  });

  it("평범한 경로는 그대로 둔다", () => {
    expect(escapeFilterPath("/var/data/jobs/abc/subtitle.ass")).toBe(
      "/var/data/jobs/abc/subtitle.ass",
    );
  });
});

describe("buildRenderGraph", () => {
  it("아무것도 없으면 원본 스트림을 그대로 쓴다", () => {
    expect(buildRenderGraph("", null)).toEqual({ filter: "", mapTarget: "0:v:0" });
  });

  it("모자이크만 있으면 그 출력 라벨을 매핑한다", () => {
    const graph = buildRenderGraph("[0:v]split=2[base][src0]...[vmosaic]", "vmosaic");
    expect(graph.mapTarget).toBe("[vmosaic]");
    expect(graph.filter).not.toContain("ass=");
  });

  it("자막만 있으면 원본 위에 바로 굽는다", () => {
    const graph = buildRenderGraph("", null, "/jobs/a/subtitle.ass");
    expect(graph.filter).toBe("[0:v]ass=filename='/jobs/a/subtitle.ass'[vout]");
    expect(graph.mapTarget).toBe("[vout]");
  });

  it("둘 다 있으면 모자이크 결과 위에 자막을 얹는다", () => {
    const graph = buildRenderGraph("[0:v]split=2[base][src0]...[vmosaic]", "vmosaic", "/a/s.ass");
    expect(graph.filter).toContain(";[vmosaic]ass=filename='/a/s.ass'[vout]");
    expect(graph.mapTarget).toBe("[vout]");
  });

  it("자막 경로의 특수문자를 이스케이프한다", () => {
    const graph = buildRenderGraph("", null, "/tmp/my dir:x/s.ass");
    expect(graph.filter).toContain("'/tmp/my dir\\:x/s.ass'");
  });
});
