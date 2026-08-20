import { errorResponse } from "@/lib/video/http";
import { enqueueJob } from "@/lib/video/jobs";
import { normalizeJobOptions, OptionsError } from "@/lib/video/options";
import { isSafeId } from "@/lib/video/storage";
import { loadVideoMeta } from "@/lib/video/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 처리 잡을 만든다. 실제 인코딩은 백그라운드에서 돈다. */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("요청 본문을 읽지 못했습니다.");
  }

  const videoId = (body as { videoId?: unknown })?.videoId;
  if (typeof videoId !== "string" || !isSafeId(videoId)) {
    return errorResponse("영상 식별자가 올바르지 않습니다.");
  }

  const video = await loadVideoMeta(videoId);
  if (!video) return errorResponse("원본 영상을 찾을 수 없습니다. 다시 업로드해 주세요.", 404);

  try {
    const options = normalizeJobOptions(body, video);
    const job = enqueueJob(videoId, options);
    return Response.json(job, { status: 202 });
  } catch (error) {
    if (error instanceof OptionsError) return errorResponse(error.message);
    throw error;
  }
}
