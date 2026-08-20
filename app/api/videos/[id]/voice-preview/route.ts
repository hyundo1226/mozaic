import { createHash } from "node:crypto";
import { access } from "node:fs/promises";
import path from "node:path";

import { filterCaps, runFfmpeg } from "@/lib/video/ffmpeg";
import { fileResponse } from "@/lib/video/http";
import { isSafeId, sourcePath, uploadDir } from "@/lib/video/storage";
import type { VoicePresetId } from "@/lib/video/types";
import { loadVideoMeta } from "@/lib/video/videos";
import {
  buildVoiceFilterChain,
  DEFAULT_INTENSITY,
  MAX_INTENSITY,
  MIN_INTENSITY,
  VOICE_PRESETS,
} from "@/lib/video/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 미리 듣기 길이(초). 톤을 판단하기엔 충분하고 만드는 데는 1초도 안 걸린다. */
const PREVIEW_SECONDS = 6;

const VOICE_IDS = new Set<string>(VOICE_PRESETS.map((p) => p.id));

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * 고른 프리셋으로 변조한 짧은 오디오를 돌려준다.
 *
 * 프리셋이 열 개가 넘어서 결과를 끝까지 만들어봐야 알 수 있으면 고르기 어렵다.
 * 몇 초짜리를 즉석에서 만들어 들려준다.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!isSafeId(id)) return new Response("잘못된 요청입니다.", { status: 400 });

  const video = await loadVideoMeta(id);
  if (!video) return new Response("영상을 찾을 수 없습니다.", { status: 404 });
  if (!video.hasAudio) return new Response("오디오 트랙이 없습니다.", { status: 409 });

  const search = new URL(request.url).searchParams;
  const presetParam = search.get("preset") ?? "none";
  const preset = (VOICE_IDS.has(presetParam) ? presetParam : "none") as VoicePresetId;
  const intensity = clamp(
    Number(search.get("intensity") ?? DEFAULT_INTENSITY) || DEFAULT_INTENSITY,
    MIN_INTENSITY,
    MAX_INTENSITY,
  );
  const start = clamp(Number(search.get("start") ?? 0) || 0, 0, Math.max(0, video.duration - 1));

  const caps = await filterCaps();
  const chain = buildVoiceFilterChain(preset, intensity, caps);

  const key = createHash("sha1")
    .update(`${preset}|${intensity}|${start.toFixed(2)}|${chain}`)
    .digest("hex")
    .slice(0, 16);
  const target = path.join(uploadDir(id), `preview-${key}.m4a`);

  // 같은 설정으로 다시 물어보면 만들어둔 것을 그대로 준다.
  const cached = await access(target).then(
    () => true,
    () => false,
  );

  if (!cached) {
    const args = [
      "-hide_banner",
      "-nostdin",
      "-loglevel",
      "error",
      "-y",
      "-ss",
      start.toFixed(2),
      "-t",
      String(PREVIEW_SECONDS),
      "-i",
      sourcePath(id),
      "-vn",
    ];
    if (chain) args.push("-af", chain);
    args.push("-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2", target);

    try {
      await runFfmpeg(args);
    } catch (error) {
      return new Response(
        error instanceof Error ? error.message : "미리 듣기를 만들지 못했습니다.",
        { status: 500 },
      );
    }
  }

  return fileResponse(target, {
    contentType: "audio/mp4",
    range: request.headers.get("range"),
  });
}
