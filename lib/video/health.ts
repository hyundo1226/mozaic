/** 서버가 처리에 필요한 도구를 갖췄는지 확인한다. UI가 미리 경고를 띄우는 데 쓴다. */

import { spawn } from "node:child_process";

import { config } from "./config";
import { filterCaps } from "./ffmpeg";

export interface HealthReport {
  ffmpeg: boolean;
  /** 길이를 유지한 채 피치만 바꾸는 필터. 없으면 대체 경로로 돈다. */
  rubberband: boolean;
  /** 음성 인식 사이드카를 돌릴 수 있는지. */
  transcription: boolean;
  /** 자막을 못 쓸 때 사용자에게 보여줄 이유. */
  transcriptionHint?: string;
}

function probeCommand(command: string, args: string[], timeoutMs = 15_000): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "ignore" });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve(false);
    }, timeoutMs);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

let cached: { at: number; report: HealthReport } | null = null;
const CACHE_MS = 60_000;

export async function checkHealth(): Promise<HealthReport> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.report;

  const [ffmpeg, transcription] = await Promise.all([
    probeCommand(config.ffmpeg, ["-version"]),
    probeCommand(config.python, ["-c", "import faster_whisper"]),
  ]);

  const caps = ffmpeg ? await filterCaps() : { rubberband: false };

  const report: HealthReport = {
    ffmpeg,
    rubberband: caps.rubberband,
    transcription,
    transcriptionHint: transcription
      ? undefined
      : `자동 자막을 쓰려면 서버에 faster-whisper가 필요합니다. \`pip install faster-whisper\` 후 다시 시도하세요.`,
  };

  cached = { at: Date.now(), report };
  return report;
}
