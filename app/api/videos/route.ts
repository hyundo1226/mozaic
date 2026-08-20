import { createWriteStream } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { mkdir } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { config } from "@/lib/video/config";
import { probeVideo } from "@/lib/video/ffmpeg";
import { errorResponse } from "@/lib/video/http";
import { newId } from "@/lib/video/jobs";
import { ensureStorage, removeUploadDir, sourcePath, uploadDir } from "@/lib/video/storage";
import { saveVideoMeta } from "@/lib/video/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 영상 업로드.
 *
 * 본문은 파일 바이트 그대로 받고 파일명은 `x-filename` 헤더로 받는다. FormData로 받으면
 * 큰 파일이 통째로 메모리에 올라오기 때문에, 디스크로 곧장 흘려보낸다.
 */
export async function POST(request: Request): Promise<Response> {
  if (!request.body) return errorResponse("업로드할 파일이 없습니다.");

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > config.maxUploadBytes) {
    const limitMb = Math.round(config.maxUploadBytes / 1024 / 1024);
    return errorResponse(`파일이 너무 큽니다. ${limitMb}MB 이하만 올릴 수 있습니다.`, 413);
  }

  const rawName = request.headers.get("x-filename");
  const filename = rawName ? decodeURIComponent(rawName).slice(0, 200) : "video.mp4";

  await ensureStorage();
  const videoId = newId();
  await mkdir(uploadDir(videoId), { recursive: true });
  const target = sourcePath(videoId);

  try {
    await pipeline(Readable.fromWeb(request.body as never), createWriteStream(target));
  } catch (error) {
    await removeUploadDir(videoId);
    return errorResponse(
      `업로드를 마치지 못했습니다: ${error instanceof Error ? error.message : String(error)}`,
      500,
    );
  }

  const info = await stat(target);
  if (info.size === 0) {
    await removeUploadDir(videoId);
    return errorResponse("빈 파일입니다.");
  }
  if (info.size > config.maxUploadBytes) {
    await removeUploadDir(videoId);
    const limitMb = Math.round(config.maxUploadBytes / 1024 / 1024);
    return errorResponse(`파일이 너무 큽니다. ${limitMb}MB 이하만 올릴 수 있습니다.`, 413);
  }

  try {
    const meta = await probeVideo(target, { id: videoId, filename, sizeBytes: info.size });

    if (meta.duration > config.maxDurationSeconds) {
      await removeUploadDir(videoId);
      const limitMin = Math.round(config.maxDurationSeconds / 60);
      return errorResponse(`영상이 너무 깁니다. ${limitMin}분 이하만 처리할 수 있습니다.`, 413);
    }

    await saveVideoMeta(meta);
    return Response.json(meta, { status: 201 });
  } catch (error) {
    await rm(target, { force: true });
    await removeUploadDir(videoId);
    return errorResponse(
      error instanceof Error ? error.message : "영상 정보를 읽지 못했습니다.",
      415,
    );
  }
}
