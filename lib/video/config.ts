/** 서버 설정. 모두 환경 변수로 덮어쓸 수 있다. */

import path from "node:path";

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function envStr(name: string, fallback: string): string {
  const raw = process.env[name]?.trim();
  return raw ? raw : fallback;
}

export const config = {
  /** 업로드 원본과 잡 산출물이 쌓이는 곳. */
  storageDir: path.resolve(envStr("MOZAIC_STORAGE_DIR", path.join(process.cwd(), "storage"))),

  ffmpeg: envStr("MOZAIC_FFMPEG", "ffmpeg"),
  ffprobe: envStr("MOZAIC_FFPROBE", "ffprobe"),
  python: envStr("MOZAIC_PYTHON", "python3"),

  maxUploadBytes: envInt("MOZAIC_MAX_UPLOAD_MB", 1024) * 1024 * 1024,
  maxDurationSeconds: envInt("MOZAIC_MAX_DURATION_SECONDS", 1800),

  videoCrf: envInt("MOZAIC_VIDEO_CRF", 20),
  videoPreset: envStr("MOZAIC_VIDEO_PRESET", "veryfast"),
  audioBitrate: envStr("MOZAIC_AUDIO_BITRATE", "192k"),

  whisperModel: envStr("MOZAIC_WHISPER_MODEL", "small"),
  whisperDevice: envStr("MOZAIC_WHISPER_DEVICE", "auto"),
  whisperComputeType: envStr("MOZAIC_WHISPER_COMPUTE_TYPE", "int8"),
  whisperDownloadRoot: envStr("MOZAIC_WHISPER_DOWNLOAD_ROOT", ""),

  /** 미리보기 모드에서 처리할 앞부분 길이(초). */
  previewSeconds: envInt("MOZAIC_PREVIEW_SECONDS", 15),
  /** 완료된 잡을 지우기까지 걸리는 시간(초). 0이면 지우지 않는다. */
  jobTtlSeconds: envInt("MOZAIC_JOB_TTL_SECONDS", 6 * 3600),
} as const;
