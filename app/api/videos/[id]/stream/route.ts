import { fileResponse } from "@/lib/video/http";
import { ensurePreview } from "@/lib/video/preview";
import { isSafeId, sourcePath } from "@/lib/video/storage";
import { loadVideoMeta } from "@/lib/video/videos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 편집기 미리보기용 영상. `<video>`가 탐색할 수 있게 Range를 지원한다.
 *
 * 브라우저가 원본을 그대로 틀 수 있으면 원본을 준다. 못 트는 형식이면 첫 요청에서
 * H.264 사본을 만들어 두고 그것을 준다.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!isSafeId(id)) return new Response("잘못된 요청입니다.", { status: 400 });

  const meta = await loadVideoMeta(id);
  if (!meta) return new Response("영상을 찾을 수 없습니다.", { status: 404 });

  if (meta.webPlayable) {
    return fileResponse(sourcePath(id), {
      contentType: meta.mimeType,
      range: request.headers.get("range"),
    });
  }

  try {
    const preview = await ensurePreview(id);
    return fileResponse(preview, {
      contentType: "video/mp4",
      range: request.headers.get("range"),
    });
  } catch (error) {
    return new Response(
      `미리보기를 만들지 못했습니다: ${error instanceof Error ? error.message : String(error)}`,
      { status: 500 },
    );
  }
}
