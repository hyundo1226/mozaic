"use client"

import * as React from "react"
import {
  CheckCircle2Icon,
  DownloadIcon,
  FileTextIcon,
  Loader2Icon,
  TriangleAlertIcon,
  XCircleIcon,
} from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import type { JobResponse } from "@/lib/api"
import type { JobStage } from "@/lib/video/types"

interface ResultPanelProps {
  job: JobResponse
  onCancel: () => void
  onReset: () => void
}

const STAGE_LABELS: Record<JobStage, string> = {
  queued: "대기 중",
  "extracting-audio": "음성 추출",
  transcribing: "음성 인식",
  "modulating-voice": "음성 변조",
  rendering: "영상 굽는 중",
  done: "완료",
  failed: "실패",
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function ResultPanel({ job, onCancel, onReset }: ResultPanelProps) {
  const { stage, percent, message } = job.progress
  const done = stage === "done"
  const failed = stage === "failed"
  // 음성 인식은 진행률을 알 수 없어서 멈춘 것처럼 보인다. 물결로 표시한다.
  const indeterminate = stage === "transcribing"

  if (failed) {
    return (
      <div className="space-y-4">
        <Alert variant="destructive">
          <XCircleIcon />
          <AlertTitle>처리하지 못했습니다</AlertTitle>
          <AlertDescription>{job.error ?? message}</AlertDescription>
        </Alert>
        <Button type="button" variant="outline" onClick={onReset}>
          설정으로 돌아가기
        </Button>
      </div>
    )
  }

  if (!done) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Loader2Icon className="size-4 animate-spin" aria-hidden />
          {STAGE_LABELS[stage]}
        </div>
        <Progress value={indeterminate ? null : percent} aria-label="처리 진행률" />
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {message}
          {indeterminate ? "" : ` · ${percent}%`}
        </p>
        <Button type="button" variant="outline" onClick={onCancel}>
          취소
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400">
        <CheckCircle2Icon className="size-4" aria-hidden />
        처리가 끝났습니다
      </div>

      <video
        src={`/api/jobs/${job.id}/download?inline=1`}
        controls
        className="w-full rounded-lg bg-black"
      />

      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">길이</dt>
          <dd className="font-mono tabular-nums">{Math.round(job.result?.duration ?? 0)}초</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">크기</dt>
          <dd className="font-mono tabular-nums">{formatSize(job.result?.sizeBytes ?? 0)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">자막</dt>
          <dd className="font-mono tabular-nums">
            {job.result?.subtitleSegments ? `${job.result.subtitleSegments}줄` : "없음"}
          </dd>
        </div>
      </dl>

      {job.warning ? (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>자막은 넣지 못했습니다</AlertTitle>
          <AlertDescription>{job.warning}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href={`/api/jobs/${job.id}/download`} download>
            <DownloadIcon />
            영상 내려받기
          </a>
        </Button>
        {job.result?.subtitleSegments ? (
          <Button asChild variant="outline">
            <a href={`/api/jobs/${job.id}/subtitle`} download>
              <FileTextIcon />
              자막(SRT)
            </a>
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={onReset}>
          설정 다시 만지기
        </Button>
      </div>
    </div>
  )
}
