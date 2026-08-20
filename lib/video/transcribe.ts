/**
 * 음성 인식.
 *
 * faster-whisper는 파이썬 라이브러리라서 `scripts/transcribe.py`를 자식 프로세스로 부른다.
 * 무거운 모델을 Node 프로세스 안에 올리지 않아도 되고, 실패해도 서버가 함께 죽지 않는다.
 */

import { spawn } from "node:child_process";
import path from "node:path";

import { config } from "./config";
import type { TranscriptSegment } from "./types";

export class TranscribeError extends Error {
  constructor(
    message: string,
    /** 사용자가 바로 시도해볼 수 있는 해결책. */
    readonly hint = "",
  ) {
    super(message);
    this.name = "TranscribeError";
  }
}

interface SidecarSuccess {
  ok: true;
  language: string;
  segments: TranscriptSegment[];
}

interface SidecarFailure {
  ok: false;
  error: string;
  hint?: string;
}

export interface TranscribeResult {
  language: string;
  segments: TranscriptSegment[];
}

function scriptPath(): string {
  return path.join(process.cwd(), "scripts", "transcribe.py");
}

/**
 * 16kHz mono WAV를 전사한다.
 *
 * @param language "auto"면 Whisper가 언어를 추측한다.
 */
export function transcribe(
  audioPath: string,
  language: string,
  signal?: AbortSignal,
): Promise<TranscribeResult> {
  const args = [
    scriptPath(),
    "--audio",
    audioPath,
    "--model",
    config.whisperModel,
    "--language",
    language || "ko",
    "--device",
    config.whisperDevice,
    "--compute-type",
    config.whisperComputeType,
  ];
  if (config.whisperDownloadRoot) {
    args.push("--download-root", config.whisperDownloadRoot);
  }

  return new Promise((resolve, reject) => {
    const child = spawn(config.python, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });

    const onAbort = () => child.kill("SIGKILL");
    signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", (error) => {
      signal?.removeEventListener("abort", onAbort);
      reject(
        new TranscribeError(
          `음성 인식 프로세스를 실행하지 못했습니다: ${error.message}`,
          `파이썬 실행 파일(${config.python})이 있는지 확인하세요. MOZAIC_PYTHON으로 경로를 지정할 수 있습니다.`,
        ),
      );
    });

    child.on("close", () => {
      signal?.removeEventListener("abort", onAbort);

      // 스크립트는 성공하든 실패하든 마지막 줄에 JSON 한 줄을 남긴다.
      const lastLine = stdout.trim().split("\n").filter(Boolean).pop();
      if (!lastLine) {
        reject(
          new TranscribeError(
            "음성 인식 결과를 읽지 못했습니다.",
            stderr.trim().split("\n").slice(-3).join("\n"),
          ),
        );
        return;
      }

      let parsed: SidecarSuccess | SidecarFailure;
      try {
        parsed = JSON.parse(lastLine) as SidecarSuccess | SidecarFailure;
      } catch {
        reject(new TranscribeError("음성 인식 결과를 해석하지 못했습니다.", lastLine.slice(0, 300)));
        return;
      }

      if (!parsed.ok) {
        reject(new TranscribeError(parsed.error, parsed.hint ?? ""));
        return;
      }

      resolve({ language: parsed.language, segments: parsed.segments });
    });
  });
}
