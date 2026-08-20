/**
 * 생성한 filtergraph가 진짜 ffmpeg에서 도는지 확인한다.
 *
 * 표현식 이스케이프나 필터 파라미터 범위 같은 것은 문자열만 봐서는 틀린 줄 모른다.
 * ffmpeg가 없는 환경에서는 통째로 건너뛴다.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildMosaicGraph } from "./mosaic";
import { buildRenderGraph, escapeFilterPath } from "./pipeline";
import { buildVoiceFilterChain, VOICE_PRESETS } from "./voice";
import type { MosaicRegion } from "./types";

const FFMPEG = process.env.MOZAIC_FFMPEG ?? "ffmpeg";

function ffmpegAvailable(): boolean {
  const probe = spawnSync(FFMPEG, ["-version"], { stdio: "ignore" });
  return probe.status === 0;
}

function hasRubberband(): boolean {
  const probe = spawnSync(FFMPEG, ["-hide_banner", "-filters"], { encoding: "utf8" });
  return probe.status === 0 && /\brubberband\b/.test(probe.stdout);
}

const available = ffmpegAvailable();
const describeIfFfmpeg = available ? describe : describe.skip;

const FRAME = { width: 320, height: 180 };
const DURATION = 2;

/** libass가 읽을 수 있는 최소한의 ASS. 자막 내용 자체는 이 테스트의 관심사가 아니다. */
const MINIMAL_ASS = [
  "[Script Info]",
  "ScriptType: v4.00+",
  `PlayResX: ${FRAME.width}`,
  `PlayResY: ${FRAME.height}`,
  "",
  "[V4+ Styles]",
  "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold," +
    " Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline," +
    " Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
  "Style: Default,Sans,20,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,2,1,2,10,10,10,1",
  "",
  "[Events]",
  "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  "Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,테스트 자막",
  "",
].join("\n");

let workDir: string;
let clip: string;

function run(args: string[]): { ok: boolean; stderr: string } {
  const result = spawnSync(FFMPEG, args, { encoding: "utf8" });
  return { ok: result.status === 0, stderr: result.stderr ?? "" };
}

function region(overrides: Partial<MosaicRegion> = {}): MosaicRegion {
  return {
    id: "r1",
    width: 0.3,
    height: 0.35,
    start: 0,
    end: DURATION,
    style: "pixelate",
    keyframes: [{ time: 0, x: 0.1, y: 0.1 }],
    ...overrides,
  };
}

describeIfFfmpeg("ffmpeg 통합", () => {
  beforeAll(() => {
    workDir = mkdtempSync(path.join(tmpdir(), "mozaic-test-"));
    clip = path.join(workDir, "clip.mp4");
    const made = run([
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `testsrc2=size=${FRAME.width}x${FRAME.height}:rate=10:duration=${DURATION}`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=220:duration=${DURATION}:sample_rate=48000`,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-shortest",
      clip,
    ]);
    expect(made.ok, made.stderr).toBe(true);
  }, 60_000);

  afterAll(() => {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  it(
    "움직이는 영역과 세 가지 스타일이 섞인 그래프가 실제로 인코딩된다",
    () => {
      const graph = buildMosaicGraph(
        [
          region({
            keyframes: [
              { time: 0, x: 0.05, y: 0.05 },
              { time: 1, x: 0.5, y: 0.4 },
              { time: 2, x: 0.6, y: 0.1 },
            ],
          }),
          region({ id: "r2", style: "blur", strength: 90, width: 0.2, height: 0.2 }),
          region({ id: "r3", style: "black", start: 0.5, end: 1.5, width: 0.15, height: 0.15 }),
        ],
        FRAME,
        70,
        DURATION,
      );

      expect(graph.appliedRegions).toBe(3);

      const out = path.join(workDir, "mosaic.mp4");
      const result = run([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        clip,
        "-filter_complex",
        graph.filter,
        "-map",
        `[${graph.outputLabel}]`,
        "-map",
        "0:a",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "ultrafast",
        "-c:a",
        "aac",
        out,
      ]);
      expect(result.ok, result.stderr).toBe(true);
    },
    120_000,
  );

  it(
    "모든 음성 프리셋이 강도 20·100·150에서 실행된다",
    () => {
      const caps = { rubberband: hasRubberband() };
      for (const preset of VOICE_PRESETS) {
        for (const intensity of [20, 100, 150]) {
          const chain = buildVoiceFilterChain(preset.id, intensity, caps);
          if (!chain) continue;
          const out = path.join(workDir, `voice-${preset.id}-${intensity}.m4a`);
          const result = run([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            clip,
            "-vn",
            "-af",
            chain,
            "-c:a",
            "aac",
            "-ar",
            "48000",
            out,
          ]);
          expect(result.ok, `${preset.id}@${intensity}: ${result.stderr}\n${chain}`).toBe(true);
        }
      }
    },
    300_000,
  );

  it(
    "모자이크와 자막을 한 그래프로 이어도 인코딩된다",
    () => {
      const mosaic = buildMosaicGraph([region(), region({ id: "r2", style: "blur" })], FRAME, 80, DURATION);
      const assPath = path.join(workDir, "chain.ass");
      spawnSync("tee", [assPath], { input: MINIMAL_ASS, stdio: ["pipe", "ignore", "ignore"] });

      const graph = buildRenderGraph(mosaic.filter, mosaic.outputLabel, assPath);
      const out = path.join(workDir, "chained.mp4");
      const result = run([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        clip,
        "-filter_complex",
        graph.filter,
        "-map",
        graph.mapTarget,
        "-an",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "ultrafast",
        out,
      ]);
      expect(result.ok, result.stderr).toBe(true);
    },
    120_000,
  );

  it(
    "특수문자가 든 경로의 자막도 ass 필터에 실린다",
    () => {
      const trickyDir = path.join(workDir, "sub dir, with:chars");
      const assPath = path.join(trickyDir, "subs.ass");
      spawnSync("mkdir", ["-p", trickyDir]);

      spawnSync("tee", [assPath], { input: MINIMAL_ASS, stdio: ["pipe", "ignore", "ignore"] });

      const out = path.join(workDir, "subtitled.mp4");
      const result = run([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        clip,
        "-filter_complex",
        `[0:v]ass=filename='${escapeFilterPath(assPath)}'[vout]`,
        "-map",
        "[vout]",
        "-an",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "ultrafast",
        out,
      ]);
      expect(result.ok, result.stderr).toBe(true);
    },
    120_000,
  );
});
