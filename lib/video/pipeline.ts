/**
 * 처리 파이프라인.
 *
 * 자막을 굽는 것도 모자이크를 씌우는 것도 재인코딩이 필요하다. 순차로 하면 화질이 두 번
 * 깎이므로, 앞 단계(오디오 추출·전사)에서 재료를 모두 준비한 뒤 마지막에 ffmpeg 한 번으로
 * 모자이크 · 자막 · 변조 오디오를 동시에 굽는다.
 */

import { stat, writeFile } from "node:fs/promises";

import { config } from "./config";
import { FfmpegError, filterCaps, parseProgressTime, runFfmpeg } from "./ffmpeg";
import { buildMosaicGraph } from "./mosaic";
import { ensureJobDir, jobFiles, sourcePath } from "./storage";
import { buildAss, buildSrt } from "./subtitle";
import { transcribe, TranscribeError } from "./transcribe";
import type { JobOptions, JobProgress, TranscriptSegment, VideoMeta } from "./types";
import { buildVoiceFilterChain } from "./voice";

export interface PipelineResult {
  duration: number;
  sizeBytes: number;
  subtitleSegments?: number;
  /** 자막을 만들려 했지만 실패했을 때의 안내. 처리 자체는 계속 진행한다. */
  subtitleWarning?: string;
}

export type ProgressReporter = (progress: JobProgress) => void;

/**
 * filtergraph 안에 파일 경로를 넣을 때 필요한 이스케이프.
 * 옵션 구분자(`:`)와 필터 구분자(`,`), 인용부호를 모두 막아야 한다.
 */
export function escapeFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/,/g, "\\,")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/;/g, "\\;");
}

export interface RenderGraph {
  /** `-filter_complex` 인자. 손댈 것이 없으면 빈 문자열. */
  filter: string;
  /** `-map`에 넣을 비디오 스트림. 필터를 안 쓰면 원본 스트림을 그대로 가리킨다. */
  mapTarget: string;
}

/**
 * 모자이크 그래프와 자막을 하나의 filtergraph로 잇는다.
 *
 * 둘 다 재인코딩이 필요한 작업이라 한 번에 걸어야 화질이 두 번 깎이지 않는다.
 */
export function buildRenderGraph(mosaicFilter: string, mosaicLabel: string | null, assPath?: string): RenderGraph {
  const parts: string[] = [];
  let label: string | null = null;

  if (mosaicFilter && mosaicLabel) {
    parts.push(mosaicFilter);
    label = mosaicLabel;
  }

  if (assPath) {
    const input = label ? `[${label}]` : "[0:v]";
    parts.push(`${input}ass=filename='${escapeFilterPath(assPath)}'[vout]`);
    label = "vout";
  }

  if (parts.length === 0) return { filter: "", mapTarget: "0:v:0" };
  return { filter: parts.join(";"), mapTarget: `[${label}]` };
}

/** 진행률을 [from, to] 구간 안으로 환산한다. */
const scale = (ratio: number, from: number, to: number) =>
  Math.round(from + Math.min(1, Math.max(0, ratio)) * (to - from));

export async function runPipeline(
  jobId: string,
  video: VideoMeta,
  options: JobOptions,
  report: ProgressReporter,
  signal?: AbortSignal,
): Promise<PipelineResult> {
  await ensureJobDir(jobId);

  const source = sourcePath(video.id);
  const previewLimit = options.previewSeconds && options.previewSeconds > 0 ? options.previewSeconds : 0;
  const duration = previewLimit ? Math.min(video.duration, previewLimit) : video.duration;
  const trimArgs = previewLimit ? ["-t", String(duration)] : [];

  const wantsSubtitles = options.subtitle.enabled && video.hasAudio;
  // 자막이 있으면 앞 단계가 전체의 40%를 차지한다.
  const renderStart = wantsSubtitles ? 40 : 0;

  let segments: TranscriptSegment[] = [];
  let subtitleWarning: string | undefined;

  if (wantsSubtitles) {
    report({ stage: "extracting-audio", percent: 2, message: "음성 트랙을 뽑아내는 중" });
    await runFfmpeg(
      [
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        ...trimArgs,
        "-i",
        source,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        jobFiles.sttAudio(jobId),
      ],
      { signal },
    );

    report({ stage: "transcribing", percent: 8, message: "음성을 받아쓰는 중 (시간이 걸립니다)" });
    try {
      const result = await transcribe(jobFiles.sttAudio(jobId), options.subtitle.language, signal);
      segments = result.segments;
    } catch (error) {
      // 자막은 부가 기능이다. 실패해도 모자이크와 변조는 끝까지 간다.
      if (error instanceof TranscribeError) {
        subtitleWarning = [error.message, error.hint].filter(Boolean).join(" ");
      } else {
        subtitleWarning = error instanceof Error ? error.message : String(error);
      }
    }

    if (segments.length > 0) {
      await writeFile(
        jobFiles.ass(jobId),
        buildAss(segments, {
          style: options.subtitle.style,
          fontScale: options.subtitle.fontScale,
          maxCharsPerLine: options.subtitle.maxCharsPerLine,
          width: video.width,
          height: video.height,
        }),
        "utf8",
      );
      await writeFile(
        jobFiles.srt(jobId),
        buildSrt(segments, options.subtitle.maxCharsPerLine),
        "utf8",
      );
    } else if (!subtitleWarning) {
      subtitleWarning = "인식된 말이 없어 자막을 넣지 않았습니다.";
    }
  }

  // --- 마지막 인코딩 한 번 ---
  const mosaic = buildMosaicGraph(
    options.mosaic.regions,
    { width: video.width, height: video.height },
    options.mosaic.strength,
    duration,
  );

  const hasSubtitleFile = segments.length > 0;
  const graph = buildRenderGraph(
    mosaic.filter,
    mosaic.outputLabel,
    hasSubtitleFile ? jobFiles.ass(jobId) : undefined,
  );

  const caps = await filterCaps();
  const audioChain = video.hasAudio
    ? buildVoiceFilterChain(options.voice.preset, options.voice.intensity, caps)
    : "";

  const args = [
    "-hide_banner",
    "-nostdin",
    "-loglevel",
    "error",
    "-y",
    ...trimArgs,
    "-i",
    source,
  ];

  if (graph.filter) {
    args.push("-filter_complex", graph.filter);
  }
  args.push("-map", graph.mapTarget);

  if (video.hasAudio) {
    args.push("-map", "0:a:0");
    if (audioChain) args.push("-af", audioChain);
  } else {
    args.push("-an");
  }

  // 손댈 것이 하나도 없으면 다시 인코딩하지 않고 그대로 복사한다.
  const untouched = !graph.filter && !audioChain;
  if (untouched) {
    args.push("-c", "copy");
  } else {
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      config.videoPreset,
      "-crf",
      String(config.videoCrf),
      "-pix_fmt",
      "yuv420p",
    );
    if (video.hasAudio) {
      args.push("-c:a", "aac", "-b:a", config.audioBitrate, "-ar", "48000");
    }
  }

  args.push("-movflags", "+faststart", "-progress", "pipe:1", "-nostats", jobFiles.output(jobId));

  report({
    stage: "rendering",
    percent: renderStart,
    message: mosaic.appliedRegions > 0 ? "모자이크와 자막을 입히는 중" : "영상을 다시 인코딩하는 중",
  });

  await runFfmpeg(args, {
    signal,
    onProgressLine: (line) => {
      const seconds = parseProgressTime(line);
      if (seconds === null || duration <= 0) return;
      report({
        stage: "rendering",
        percent: scale(seconds / duration, renderStart, 99),
        message: mosaic.appliedRegions > 0 ? "모자이크와 자막을 입히는 중" : "영상을 다시 인코딩하는 중",
      });
    },
  });

  const outputStat = await stat(jobFiles.output(jobId));

  return {
    duration,
    sizeBytes: outputStat.size,
    subtitleSegments: hasSubtitleFile ? segments.length : undefined,
    subtitleWarning,
  };
}

export { FfmpegError };
