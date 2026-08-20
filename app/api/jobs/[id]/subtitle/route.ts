import { fileResponse } from "@/lib/video/http";
import { getJob } from "@/lib/video/jobs";
import { isSafeId, jobFiles } from "@/lib/video/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 자동 생성된 자막을 SRT로 내려받는다. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!isSafeId(id)) return new Response("잘못된 요청입니다.", { status: 400 });

  const job = getJob(id);
  if (!job) return new Response("작업을 찾을 수 없습니다.", { status: 404 });

  return fileResponse(jobFiles.srt(id), {
    contentType: "application/x-subrip; charset=utf-8",
    downloadName: `mozaic-${id}.srt`,
  });
}
