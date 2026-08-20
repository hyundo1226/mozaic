/** ffmpeg / ffprobe 실행 래퍼. */

import { spawn } from "node:child_process";

import { config } from "./config";
import type { FilterCaps } from "./voice";
import type { VideoMeta } from "./types";

export class FfmpegError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly stderr: string,
  ) {
    super(message);
    this.name = "FfmpegError";
  }
}

export interface RunOptions {
  /** stdout으로 흘러나오는 `-progress` 출력을 줄 단위로 받는다. */
  onProgressLine?: (line: string) => void;
  signal?: AbortSignal;
}

/** ffmpeg를 실행하고 끝날 때까지 기다린다. */
export function runFfmpeg(args: string[], options: RunOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(config.ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let stdoutRest = "";

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (!options.onProgressLine) return;
      stdoutRest += chunk;
      const lines = stdoutRest.split("\n");
      stdoutRest = lines.pop() ?? "";
      for (const line of lines) options.onProgressLine(line.trim());
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      // 오류 메시지는 끝부분만 있으면 충분하다. 무한히 쌓이지 않게 자른다.
      stderr = (stderr + chunk).slice(-8000);
    });

    const onAbort = () => child.kill("SIGKILL");
    options.signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", (error) => {
      options.signal?.removeEventListener("abort", onAbort);
      reject(new FfmpegError(`ffmpeg를 실행할 수 없습니다: ${error.message}`, null, stderr));
    });

    child.on("close", (code) => {
      options.signal?.removeEventListener("abort", onAbort);
      if (code === 0) {
        resolve();
        return;
      }
      const tail = stderr.trim().split("\n").slice(-8).join("\n");
      reject(new FfmpegError(`ffmpeg가 실패했습니다 (exit ${code})\n${tail}`, code, stderr));
    });
  });
}

function runCapture(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on("error", (error) =>
      reject(new FfmpegError(`${command}를 실행할 수 없습니다: ${error.message}`, null, stderr)),
    );
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new FfmpegError(`${command}가 실패했습니다 (exit ${code})\n${stderr}`, code, stderr));
    });
  });
}

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
}

interface ProbeResult {
  streams?: ProbeStream[];
  format?: { duration?: string; size?: string; format_name?: string };
}

/** 브라우저가 `<video>`로 바로 트는 컨테이너. ffprobe의 format_name은 쉼표로 여러 개가 온다. */
const WEB_CONTAINERS = ["mp4", "mov", "m4a", "3gp", "webm", "matroska"];
/** 브라우저가 널리 지원하는 코덱. */
const WEB_VIDEO_CODECS = ["h264", "vp8", "vp9", "av1"];
const WEB_AUDIO_CODECS = ["aac", "mp3", "opus", "vorbis", "flac"];

/**
 * 원본을 편집기 미리보기로 그대로 쓸 수 있는지 판단한다.
 *
 * MKV에 담긴 H.265나 AVI 같은 것은 ffmpeg는 읽지만 브라우저는 못 튼다. 그런 파일은
 * 편집용 사본을 따로 만들어야 화면에서 영역을 잡을 수 있다.
 */
function isWebPlayable(
  formatName: string,
  videoCodec: string | undefined,
  audioCodec: string | undefined,
): boolean {
  const containers = formatName.split(",").map((name) => name.trim().toLowerCase());
  if (!containers.some((name) => WEB_CONTAINERS.includes(name))) return false;
  if (!videoCodec || !WEB_VIDEO_CODECS.includes(videoCodec)) return false;
  if (audioCodec && !WEB_AUDIO_CODECS.includes(audioCodec)) return false;
  return true;
}

/** 컨테이너에 맞는 Content-Type. */
function mimeFor(formatName: string): string {
  const containers = formatName.split(",").map((name) => name.trim().toLowerCase());
  if (containers.includes("webm") || containers.includes("matroska")) return "video/webm";
  return "video/mp4";
}

/** "30000/1001" 같은 유리수 표기를 초당 프레임 수로 바꾼다. */
function parseFrameRate(value: string | undefined): number {
  if (!value) return 0;
  const [num, den] = value.split("/");
  const n = Number(num);
  const d = den === undefined ? 1 : Number(den);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return 0;
  return n / d;
}

/** 영상 파일에서 UI와 파이프라인이 필요한 정보만 뽑아온다. */
export async function probeVideo(
  filePath: string,
  identity: { id: string; filename: string; sizeBytes: number },
): Promise<VideoMeta> {
  const raw = await runCapture(config.ffprobe, [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    filePath,
  ]);

  const parsed = JSON.parse(raw) as ProbeResult;
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  if (!video || !video.width || !video.height) {
    throw new FfmpegError("영상 트랙을 찾지 못했습니다. 지원하지 않는 파일 형식입니다.", null, "");
  }

  const audio = streams.find((s) => s.codec_type === "audio");
  const duration = Number(parsed.format?.duration ?? video.duration ?? 0);
  const fps = parseFrameRate(video.avg_frame_rate) || parseFrameRate(video.r_frame_rate) || 30;
  const formatName = parsed.format?.format_name ?? "";

  return {
    id: identity.id,
    filename: identity.filename,
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    width: video.width,
    height: video.height,
    fps: Math.round(fps * 1000) / 1000,
    hasAudio: audio !== undefined,
    sizeBytes: identity.sizeBytes,
    webPlayable: isWebPlayable(formatName, video.codec_name, audio?.codec_name),
    mimeType: mimeFor(formatName),
  };
}

let cachedCaps: FilterCaps | null = null;

/** 현재 ffmpeg 빌드가 어떤 필터를 갖고 있는지 한 번만 확인해 캐시한다. */
export async function filterCaps(): Promise<FilterCaps> {
  if (cachedCaps) return cachedCaps;
  try {
    const out = await runCapture(config.ffmpeg, ["-hide_banner", "-filters"]);
    cachedCaps = { rubberband: /\brubberband\b/.test(out) };
  } catch {
    // 필터 목록을 못 읽으면 없는 쪽으로 가정한다. 대체 경로가 항상 동작하기 때문.
    cachedCaps = { rubberband: false };
  }
  return cachedCaps;
}

/** `-progress pipe:1` 출력에서 현재 처리 시각(초)을 읽는다. 없으면 null. */
export function parseProgressTime(line: string): number | null {
  const match = /^out_time_ms=(\d+)$/.exec(line);
  if (match) return Number(match[1]) / 1_000_000;
  const us = /^out_time_us=(\d+)$/.exec(line);
  if (us) return Number(us[1]) / 1_000_000;
  return null;
}
