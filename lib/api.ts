/** 브라우저에서 서버 API를 부르는 얇은 래퍼. */

import type { HealthReport } from "@/lib/video/health";
import type { JobOptions, JobState, VideoMeta } from "@/lib/video/types";

export interface JobResponse extends JobState {
  warning?: string;
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string; hint?: string };
    return [body.error, body.hint].filter(Boolean).join(" ") || `요청이 실패했습니다 (${response.status})`;
  } catch {
    return `요청이 실패했습니다 (${response.status})`;
  }
}

/**
 * 영상을 올린다.
 *
 * `fetch`로는 업로드 진행률을 알 수 없어서 XHR을 쓴다. 큰 파일을 올릴 때
 * 진행률이 없으면 멈춘 것처럼 보인다.
 */
export function uploadVideo(
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal,
): Promise<VideoMeta> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/videos");
    xhr.setRequestHeader("x-filename", encodeURIComponent(file.name));
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText) as VideoMeta);
        return;
      }
      try {
        const body = JSON.parse(xhr.responseText) as { error?: string; hint?: string };
        reject(new Error([body.error, body.hint].filter(Boolean).join(" ") || "업로드에 실패했습니다."));
      } catch {
        reject(new Error(`업로드에 실패했습니다 (${xhr.status})`));
      }
    });

    xhr.addEventListener("error", () => reject(new Error("업로드 중 네트워크 오류가 발생했습니다.")));
    xhr.addEventListener("abort", () => reject(new DOMException("취소되었습니다.", "AbortError")));

    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

export async function createJob(videoId: string, options: JobOptions): Promise<JobResponse> {
  const response = await fetch("/api/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ videoId, ...options }),
  });
  if (!response.ok) throw new Error(await readError(response));
  return (await response.json()) as JobResponse;
}

export async function fetchJob(jobId: string, signal?: AbortSignal): Promise<JobResponse> {
  const response = await fetch(`/api/jobs/${jobId}`, { cache: "no-store", signal });
  if (!response.ok) throw new Error(await readError(response));
  return (await response.json()) as JobResponse;
}

export async function cancelJob(jobId: string): Promise<void> {
  await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
}

export async function fetchHealth(): Promise<HealthReport> {
  const response = await fetch("/api/health", { cache: "no-store" });
  if (!response.ok) throw new Error(await readError(response));
  return (await response.json()) as HealthReport;
}
