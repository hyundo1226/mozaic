import { fileResponse } from "@/lib/video/http";
import { getJob } from "@/lib/video/jobs";
import { isSafeId, jobFiles } from "@/lib/video/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 완성된 영상. `?inline=1`이면 브라우저에서 바로 재생한다. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!isSafeId(id)) return new Response("잘못된 요청입니다.", { status: 400 });

  const job = getJob(id);
  if (!job) return new Response("작업을 찾을 수 없습니다.", { status: 404 });
  if (job.progress.stage !== "done") {
    return new Response("아직 처리가 끝나지 않았습니다.", { status: 409 });
  }

  const inline = new URL(request.url).searchParams.get("inline") === "1";

  return fileResponse(jobFiles.output(id), {
    contentType: "video/mp4",
    downloadName: inline ? undefined : `mozaic-${id}.mp4`,
    range: request.headers.get("range"),
  });
}
