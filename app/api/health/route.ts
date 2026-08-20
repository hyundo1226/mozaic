import { checkHealth } from "@/lib/video/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 처리에 필요한 외부 도구가 준비됐는지 알려준다. */
export async function GET(): Promise<Response> {
  const report = await checkHealth();
  return Response.json(report, { headers: { "Cache-Control": "no-store" } });
}
