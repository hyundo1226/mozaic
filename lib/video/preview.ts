/**
 * 편집용 미리보기 사본.
 *
 * 원본이 브라우저가 못 트는 형식이면 편집기에서 영역을 잡을 수가 없다. 그럴 때만
 * H.264/AAC 사본을 한 번 만들어 두고 재생에 쓴다. 실제 처리는 늘 원본으로 한다.
 */

import { access } from "node:fs/promises";

import { config } from "./config";
import { runFfmpeg } from "./ffmpeg";
import { previewPath, sourcePath } from "./storage";

/** 미리보기 사본의 세로 해상도 상한. 영역만 잡으면 되니 원본 화질이 필요 없다. */
const MAX_HEIGHT = 720;

/** 같은 영상에 대해 변환이 두 번 돌지 않게 붙잡아 두는 약속. */
const inFlight = new Map<string, Promise<string>>();

async function exists(filePath: string): Promise<boolean> {
  return access(filePath).then(
    () => true,
    () => false,
  );
}

/** 미리보기 사본 경로를 돌려준다. 없으면 만든다. */
export function ensurePreview(videoId: string): Promise<string> {
  const target = previewPath(videoId);

  const running = inFlight.get(videoId);
  if (running) return running;

  const task = (async () => {
    if (await exists(target)) return target;

    await runFfmpeg([
      "-hide_banner",
      "-nostdin",
      "-loglevel",
      "error",
      "-y",
      "-i",
      sourcePath(videoId),
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      "-vf",
      `scale=-2:'min(${MAX_HEIGHT},ih)'`,
      "-c:v",
      "libx264",
      "-preset",
      config.videoPreset,
      "-crf",
      "28",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      target,
    ]);

    return target;
  })().finally(() => {
    inFlight.delete(videoId);
  });

  inFlight.set(videoId, task);
  return task;
}
