/**
 * 잡 저장소와 큐.
 *
 * 상태는 프로세스 메모리에 두고 산출물은 잡 디렉터리에 쌓는다. 단일 인스턴스 전제이며,
 * 여러 인스턴스로 늘릴 때 갈아끼울 자리는 이 모듈 하나다.
 */

import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

import { config } from "./config";
import { runPipeline } from "./pipeline";
import { ensureJobDir, jobFiles, removeJobDir } from "./storage";
import type { JobOptions, JobProgress, JobState } from "./types";
import { loadVideoMeta } from "./videos";

export interface JobRecord extends JobState {
  /** 자막을 못 만들었을 때의 안내. 처리 자체는 성공한 경우에도 채워질 수 있다. */
  warning?: string;
}

interface JobStore {
  jobs: Map<string, JobRecord>;
  controllers: Map<string, AbortController>;
  queue: string[];
  running: number;
}

const MAX_CONCURRENT = 2;

/**
 * 개발 모드에서는 모듈이 다시 평가되므로 전역에 붙여 상태를 잃지 않게 한다.
 */
const globalStore = globalThis as typeof globalThis & { __mozaicJobs?: JobStore };

function store(): JobStore {
  globalStore.__mozaicJobs ??= {
    jobs: new Map(),
    controllers: new Map(),
    queue: [],
    running: 0,
  };
  return globalStore.__mozaicJobs;
}

export function newId(): string {
  return randomBytes(12).toString("base64url");
}

async function persist(job: JobRecord): Promise<void> {
  try {
    await ensureJobDir(job.id);
    await writeFile(jobFiles.state(job.id), JSON.stringify(job, null, 2), "utf8");
  } catch {
    // 상태 파일은 편의 기능이다. 못 써도 처리는 계속한다.
  }
}

export function getJob(jobId: string): JobRecord | null {
  return store().jobs.get(jobId) ?? null;
}

export function listJobs(): JobRecord[] {
  return [...store().jobs.values()].sort((a, b) => b.createdAt - a.createdAt);
}

/** 잡을 만들고 큐에 넣는다. 실제 처리는 빈 자리가 나면 시작한다. */
export function enqueueJob(videoId: string, options: JobOptions): JobRecord {
  const job: JobRecord = {
    id: newId(),
    videoId,
    options,
    progress: { stage: "queued", percent: 0, message: "차례를 기다리는 중" },
    createdAt: Date.now(),
  };

  const s = store();
  s.jobs.set(job.id, job);
  s.queue.push(job.id);
  void persist(job);
  pump();
  return job;
}

/** 진행 중인 잡을 취소한다. */
export function cancelJob(jobId: string): boolean {
  const s = store();
  const job = s.jobs.get(jobId);
  if (!job) return false;
  if (job.progress.stage === "done" || job.progress.stage === "failed") return false;

  s.controllers.get(jobId)?.abort();
  s.queue = s.queue.filter((id) => id !== jobId);
  finish(job, "취소되었습니다.");
  return true;
}

function update(job: JobRecord, progress: JobProgress): void {
  job.progress = progress;
}

function finish(job: JobRecord, error?: string): void {
  job.finishedAt = Date.now();
  if (error) {
    job.error = error;
    job.progress = { stage: "failed", percent: 100, message: error };
  }
  void persist(job);
  scheduleCleanup(job.id);
}

function scheduleCleanup(jobId: string): void {
  if (config.jobTtlSeconds <= 0) return;
  const timer = setTimeout(() => {
    store().jobs.delete(jobId);
    void removeJobDir(jobId);
  }, config.jobTtlSeconds * 1000);
  // 정리 타이머 때문에 프로세스가 살아 있을 필요는 없다.
  timer.unref?.();
}

/** 큐에서 다음 잡을 꺼내 동시 실행 한도만큼 돌린다. */
function pump(): void {
  const s = store();
  while (s.running < MAX_CONCURRENT && s.queue.length > 0) {
    const jobId = s.queue.shift()!;
    const job = s.jobs.get(jobId);
    if (!job) continue;
    s.running += 1;
    void process(job).finally(() => {
      s.running -= 1;
      s.controllers.delete(job.id);
      pump();
    });
  }
}

async function process(job: JobRecord): Promise<void> {
  const s = store();
  const controller = new AbortController();
  s.controllers.set(job.id, controller);

  try {
    const video = await loadVideoMeta(job.videoId);
    if (!video) throw new Error("원본 영상을 찾지 못했습니다. 다시 업로드해 주세요.");

    const result = await runPipeline(
      job.id,
      video,
      job.options,
      (progress) => update(job, progress),
      controller.signal,
    );

    job.result = {
      duration: result.duration,
      sizeBytes: result.sizeBytes,
      subtitleSegments: result.subtitleSegments,
    };
    job.warning = result.subtitleWarning;
    job.progress = { stage: "done", percent: 100, message: "완료" };
    finish(job);
  } catch (error) {
    if (controller.signal.aborted) {
      finish(job, "취소되었습니다.");
      return;
    }
    finish(job, error instanceof Error ? error.message : String(error));
  }
}
