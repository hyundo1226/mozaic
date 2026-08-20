/** 업로드 원본과 잡 산출물의 파일 경로 규칙. */

import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { config } from "./config";

/** 경로 조작을 막기 위해 id는 이 형태만 허용한다. */
const ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;

export function isSafeId(id: string): boolean {
  return ID_PATTERN.test(id);
}

/** 외부에서 받은 id를 경로에 쓰기 전에 검증한다. */
export function assertSafeId(id: string): string {
  if (!isSafeId(id)) throw new Error(`잘못된 식별자입니다: ${id}`);
  return id;
}

export function uploadsDir(): string {
  return path.join(config.storageDir, "uploads");
}

export function uploadDir(videoId: string): string {
  return path.join(uploadsDir(), assertSafeId(videoId));
}

/** 원본 영상 파일. 확장자는 항상 .src로 통일하고 실제 컨테이너는 ffprobe로 판별한다. */
export function sourcePath(videoId: string): string {
  return path.join(uploadDir(videoId), "source.src");
}

export function metaPath(videoId: string): string {
  return path.join(uploadDir(videoId), "meta.json");
}

/**
 * 편집기에서 재생할 사본. 원본을 브라우저가 못 트는 형식(예: HEVC가 든 MKV)일 때만 만든다.
 * 처리는 언제나 원본으로 하고, 이 파일은 화면에 보여주기 위한 것이다.
 */
export function previewPath(videoId: string): string {
  return path.join(uploadDir(videoId), "preview.mp4");
}

export function jobsDir(): string {
  return path.join(config.storageDir, "jobs");
}

export function jobDir(jobId: string): string {
  return path.join(jobsDir(), assertSafeId(jobId));
}

export const jobFiles = {
  /** 전사용으로 뽑아낸 16kHz mono WAV. */
  sttAudio: (jobId: string) => path.join(jobDir(jobId), "stt.wav"),
  /** 변조를 마친 오디오. */
  voiceAudio: (jobId: string) => path.join(jobDir(jobId), "voice.m4a"),
  ass: (jobId: string) => path.join(jobDir(jobId), "subtitle.ass"),
  srt: (jobId: string) => path.join(jobDir(jobId), "subtitle.srt"),
  output: (jobId: string) => path.join(jobDir(jobId), "output.mp4"),
  state: (jobId: string) => path.join(jobDir(jobId), "job.json"),
};

export async function ensureStorage(): Promise<void> {
  await mkdir(uploadsDir(), { recursive: true });
  await mkdir(jobsDir(), { recursive: true });
}

export async function ensureJobDir(jobId: string): Promise<string> {
  const dir = jobDir(jobId);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function removeJobDir(jobId: string): Promise<void> {
  await rm(jobDir(jobId), { recursive: true, force: true });
}

export async function removeUploadDir(videoId: string): Promise<void> {
  await rm(uploadDir(videoId), { recursive: true, force: true });
}
