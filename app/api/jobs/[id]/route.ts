import { cancelJob, getJob } from "@/lib/video/jobs";
import { isSafeId } from "@/lib/video/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 잡 진행 상태. 클라이언트가 주기적으로 물어본다. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!isSafeId(id)) return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });

  const job = getJob(id);
  if (!job) return Response.json({ error: "작업을 찾을 수 없습니다." }, { status: 404 });

  return Response.json(job, { headers: { "Cache-Control": "no-store" } });
}

/** 진행 중인 잡을 취소한다. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!isSafeId(id)) return Response.json({ error: "잘못된 요청입니다." }, { status: 400 });

  const cancelled = cancelJob(id);
  if (!cancelled) return Response.json({ error: "취소할 수 없는 작업입니다." }, { status: 409 });

  return Response.json({ ok: true });
}
