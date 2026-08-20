"use client"

import * as React from "react"
import { EyeIcon, SparklesIcon, TriangleAlertIcon } from "lucide-react"

import { PlayerControls } from "@/components/studio/player-controls"
import { RegionCanvas } from "@/components/studio/region-canvas"
import { RegionList } from "@/components/studio/region-list"
import { ResultPanel } from "@/components/studio/result-panel"
import { SubtitlePanel } from "@/components/studio/subtitle-panel"
import { UploadDrop } from "@/components/studio/upload-drop"
import { VoicePanel } from "@/components/studio/voice-panel"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  cancelJob as cancelJobRequest,
  createJob,
  fetchHealth,
  fetchJob,
  uploadVideo,
  type JobResponse,
} from "@/lib/api"
import type { HealthReport } from "@/lib/video/health"
import { positionAt, removeKeyframe, shiftRegion, upsertKeyframe } from "@/lib/video/geometry"
import { DEFAULT_STRENGTH } from "@/lib/video/mosaic"
import type {
  MosaicRegion,
  SubtitleOptions,
  VideoMeta,
  VoiceOptions,
} from "@/lib/video/types"
import { DEFAULT_INTENSITY } from "@/lib/video/voice"
import { DEFAULT_FONT_SCALE, DEFAULT_MAX_CHARS_PER_LINE } from "@/lib/video/subtitle"

/** 미리보기로 뽑을 앞부분 길이(초). 서버 기본값과 맞춰둔다. */
const PREVIEW_SECONDS = 15
/** 진행률을 다시 물어보는 간격(ms). */
const POLL_INTERVAL = 800

const INITIAL_VOICE: VoiceOptions = { preset: "informant-low", intensity: DEFAULT_INTENSITY }
const INITIAL_SUBTITLE: SubtitleOptions = {
  enabled: true,
  style: "geuari",
  fontScale: DEFAULT_FONT_SCALE,
  language: "ko",
  maxCharsPerLine: DEFAULT_MAX_CHARS_PER_LINE,
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export function Studio() {
  const videoRef = React.useRef<HTMLVideoElement>(null)

  const [video, setVideo] = React.useState<VideoMeta | null>(null)
  const [uploading, setUploading] = React.useState(false)
  const [uploadPercent, setUploadPercent] = React.useState(0)
  const [uploadError, setUploadError] = React.useState<string>()

  const [regions, setRegions] = React.useState<MosaicRegion[]>([])
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [strength, setStrength] = React.useState(DEFAULT_STRENGTH)
  const [voice, setVoice] = React.useState<VoiceOptions>(INITIAL_VOICE)
  const [subtitle, setSubtitle] = React.useState<SubtitleOptions>(INITIAL_SUBTITLE)

  const [currentTime, setCurrentTime] = React.useState(0)
  const [playing, setPlaying] = React.useState(false)

  const [job, setJob] = React.useState<JobResponse | null>(null)
  const [submitError, setSubmitError] = React.useState<string>()
  const [health, setHealth] = React.useState<HealthReport | null>(null)

  React.useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null))
  }, [])

  // 재생 위치와 상태를 따라간다. 캔버스는 자체 rAF로 그리므로 여기서는 UI 표시용만 갱신한다.
  React.useEffect(() => {
    const element = videoRef.current
    if (!element) return

    const onTime = () => setCurrentTime(element.currentTime)
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)

    element.addEventListener("timeupdate", onTime)
    element.addEventListener("seeked", onTime)
    element.addEventListener("play", onPlay)
    element.addEventListener("pause", onPause)
    return () => {
      element.removeEventListener("timeupdate", onTime)
      element.removeEventListener("seeked", onTime)
      element.removeEventListener("play", onPlay)
      element.removeEventListener("pause", onPause)
    }
  }, [video])

  // 처리가 끝날 때까지 진행률을 물어본다.
  React.useEffect(() => {
    if (!job) return
    if (job.progress.stage === "done" || job.progress.stage === "failed") return

    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>

    const poll = async () => {
      try {
        const next = await fetchJob(job.id, controller.signal)
        setJob(next)
        if (next.progress.stage !== "done" && next.progress.stage !== "failed") {
          timer = setTimeout(poll, POLL_INTERVAL)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        setJob({
          ...job,
          progress: {
            stage: "failed",
            percent: 100,
            message: error instanceof Error ? error.message : "상태를 확인하지 못했습니다.",
          },
          error: error instanceof Error ? error.message : "상태를 확인하지 못했습니다.",
        })
      }
    }

    timer = setTimeout(poll, POLL_INTERVAL)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [job])

  const handleFile = React.useCallback(async (file: File) => {
    setUploadError(undefined)
    setUploading(true)
    setUploadPercent(0)
    try {
      const meta = await uploadVideo(file, setUploadPercent)
      setVideo(meta)
      setRegions([])
      setSelectedId(null)
      setCurrentTime(0)
      setJob(null)
      setSubtitle((prev) => ({ ...prev, enabled: prev.enabled && meta.hasAudio }))
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "업로드에 실패했습니다.")
    } finally {
      setUploading(false)
    }
  }, [])

  const seek = React.useCallback((time: number) => {
    const element = videoRef.current
    if (!element) return
    element.currentTime = time
    setCurrentTime(time)
  }, [])

  const handleCreate = React.useCallback(
    (rect: { x: number; y: number; width: number; height: number }) => {
      if (!video) return
      const id = `region-${Date.now().toString(36)}`
      const region: MosaicRegion = {
        id,
        width: rect.width,
        height: rect.height,
        start: 0,
        end: video.duration,
        style: "pixelate",
        keyframes: [{ time: currentTime, x: rect.x, y: rect.y }],
      }
      setRegions((prev) => [...prev, region])
      setSelectedId(id)
    },
    [currentTime, video]
  )

  const handleUpdate = React.useCallback((id: string, patch: Partial<MosaicRegion>) => {
    setRegions((prev) =>
      prev.map((region) => (region.id === id ? { ...region, ...patch } : region))
    )
  }, [])

  const handleRemove = React.useCallback((id: string) => {
    setRegions((prev) => prev.filter((region) => region.id !== id))
    setSelectedId((prev) => (prev === id ? null : prev))
  }, [])

  /**
   * 박스를 끌어 옮기면 지금 재생 위치에 추적점을 찍는다.
   *
   * 추적점이 하나뿐인 영역은 "아직 움직임을 지정하지 않은" 상태이므로, 새 점을 만드는 대신
   * 그 점을 통째로 옮긴다. 그러지 않으면 영역을 만든 직후 위치만 고쳐도 원치 않는
   * 이동 구간이 생긴다.
   */
  const handleMove = React.useCallback(
    (id: string, point: { x: number; y: number }) => {
      setRegions((prev) =>
        prev.map((region) => {
          if (region.id !== id) return region
          if (region.keyframes.length === 1) {
            return {
              ...region,
              keyframes: [{ ...region.keyframes[0], x: clamp01(point.x), y: clamp01(point.y) }],
            }
          }
          return upsertKeyframe(region, currentTime, point)
        })
      )
    },
    [currentTime]
  )

  const handleResize = React.useCallback(
    (id: string, size: { width: number; height: number }) => {
      setRegions((prev) =>
        prev.map((region) =>
          region.id === id
            ? {
                ...region,
                width: Math.max(0.01, size.width),
                height: Math.max(0.01, size.height),
              }
            : region
        )
      )
    },
    []
  )

  const handleAddKeyframe = React.useCallback(
    (id: string) => {
      setRegions((prev) =>
        prev.map((region) =>
          region.id === id
            ? upsertKeyframe(region, currentTime, positionAt(region, currentTime))
            : region
        )
      )
    },
    [currentTime]
  )

  const handleRemoveKeyframe = React.useCallback((id: string, time: number) => {
    setRegions((prev) =>
      prev.map((region) => (region.id === id ? removeKeyframe(region, time) : region))
    )
  }, [])

  const nudgeSelected = React.useCallback(
    (dx: number, dy: number) => {
      if (!selectedId) return
      setRegions((prev) =>
        prev.map((region) => (region.id === selectedId ? shiftRegion(region, dx, dy) : region))
      )
    },
    [selectedId]
  )

  const submit = React.useCallback(
    async (preview: boolean) => {
      if (!video) return
      setSubmitError(undefined)
      try {
        const created = await createJob(video.id, {
          mosaic: { strength, regions },
          voice,
          subtitle,
          previewSeconds: preview ? Math.min(PREVIEW_SECONDS, video.duration) : undefined,
        })
        setJob(created)
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : "처리를 시작하지 못했습니다.")
      }
    },
    [regions, strength, subtitle, video, voice]
  )

  const handleCancel = React.useCallback(() => {
    if (!job) return
    void cancelJobRequest(job.id)
  }, [job])

  if (!video) {
    return (
      <UploadDrop
        onFile={handleFile}
        uploading={uploading}
        percent={uploadPercent}
        error={uploadError}
      />
    )
  }

  const busy = job !== null && job.progress.stage !== "done" && job.progress.stage !== "failed"

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-4">
        {!video.webPlayable ? (
          <Alert>
            <TriangleAlertIcon />
            <AlertTitle>편집용 미리보기를 준비하고 있습니다</AlertTitle>
            <AlertDescription>
              브라우저가 바로 재생할 수 없는 형식이라 사본을 만드는 중입니다. 처음 재생될 때까지
              잠시 걸릴 수 있습니다. 결과물은 언제나 원본 화질로 만듭니다.
            </AlertDescription>
          </Alert>
        ) : null}

        <RegionCanvas
          video={video}
          regions={regions}
          strength={strength}
          selectedId={selectedId}
          currentTime={currentTime}
          onCreate={handleCreate}
          onSelect={setSelectedId}
          onMove={handleMove}
          onResize={handleResize}
          videoRef={videoRef}
        />

        <PlayerControls
          videoRef={videoRef}
          duration={video.duration}
          currentTime={currentTime}
          playing={playing}
          onSeek={seek}
        />

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>화면을 끌어 영역을 만들고, 만든 박스를 끌어 위치를 옮깁니다.</span>
          {selectedId ? (
            <span className="inline-flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => nudgeSelected(-0.005, 0)}
                aria-label="선택한 영역을 왼쪽으로"
              >
                ←
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => nudgeSelected(0.005, 0)}
                aria-label="선택한 영역을 오른쪽으로"
              >
                →
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => nudgeSelected(0, -0.005)}
                aria-label="선택한 영역을 위로"
              >
                ↑
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => nudgeSelected(0, 0.005)}
                aria-label="선택한 영역을 아래로"
              >
                ↓
              </Button>
            </span>
          ) : null}
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold">모자이크 영역 {regions.length}개</h2>
          <RegionList
            regions={regions}
            selectedId={selectedId}
            currentTime={currentTime}
            duration={video.duration}
            globalStrength={strength}
            onSelect={setSelectedId}
            onUpdate={handleUpdate}
            onRemove={handleRemove}
            onAddKeyframe={handleAddKeyframe}
            onRemoveKeyframe={handleRemoveKeyframe}
            onSeek={seek}
          />
        </div>
      </div>

      <aside className="lg:sticky lg:top-6 lg:h-fit">
        <div className="rounded-xl border bg-card p-4">
          {job ? (
            <ResultPanel job={job} onCancel={handleCancel} onReset={() => setJob(null)} />
          ) : (
            <>
              <Tabs defaultValue="mosaic">
                <TabsList className="w-full">
                  <TabsTrigger value="mosaic">모자이크</TabsTrigger>
                  <TabsTrigger value="voice">음성</TabsTrigger>
                  <TabsTrigger value="subtitle">자막</TabsTrigger>
                </TabsList>

                <TabsContent value="mosaic" className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="global-strength">전체 모자이크 강도</Label>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {strength}
                      </span>
                    </div>
                    <Slider
                      id="global-strength"
                      min={0}
                      max={100}
                      step={1}
                      value={[strength]}
                      onValueChange={([value]) => setStrength(value)}
                      aria-label="전체 모자이크 강도"
                    />
                    <p className="text-xs text-muted-foreground">
                      숫자가 클수록 블록이 굵어집니다. 화면에 바로 반영되니 눈으로 확인하며
                      맞추세요. 영역별로 따로 지정할 수도 있습니다.
                    </p>
                  </div>
                  <Separator />
                  <p className="text-xs text-muted-foreground">
                    영상 크기 {video.width}×{video.height} · {video.duration.toFixed(1)}초 ·{" "}
                    {video.hasAudio ? "오디오 있음" : "오디오 없음"}
                  </p>
                </TabsContent>

                <TabsContent value="voice">
                  <VoicePanel
                    video={video}
                    value={voice}
                    onChange={setVoice}
                    previewStart={currentTime}
                  />
                </TabsContent>

                <TabsContent value="subtitle">
                  <SubtitlePanel
                    video={video}
                    value={subtitle}
                    onChange={setSubtitle}
                    available={health?.transcription ?? true}
                    unavailableHint={health?.transcriptionHint}
                  />
                </TabsContent>
              </Tabs>

              <Separator className="my-4" />

              {submitError ? (
                <Alert variant="destructive" className="mb-3">
                  <AlertTitle>시작하지 못했습니다</AlertTitle>
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
              ) : null}

              <div className="space-y-2">
                <Button
                  type="button"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void submit(false)}
                >
                  <SparklesIcon />
                  전체 처리하기
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void submit(true)}
                >
                  <EyeIcon />
                  앞 {Math.min(PREVIEW_SECONDS, Math.round(video.duration))}초만 미리 뽑기
                </Button>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
