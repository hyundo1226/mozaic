/** 업로드된 원본 영상의 메타데이터 저장/조회. */

import { mkdir, readFile, writeFile } from "node:fs/promises";

import { metaPath, uploadDir } from "./storage";
import type { VideoMeta } from "./types";

export async function saveVideoMeta(meta: VideoMeta): Promise<void> {
  await mkdir(uploadDir(meta.id), { recursive: true });
  await writeFile(metaPath(meta.id), JSON.stringify(meta, null, 2), "utf8");
}

export async function loadVideoMeta(videoId: string): Promise<VideoMeta | null> {
  try {
    const raw = await readFile(metaPath(videoId), "utf8");
    return JSON.parse(raw) as VideoMeta;
  } catch {
    return null;
  }
}
