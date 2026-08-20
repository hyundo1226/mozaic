"use client"

import * as React from "react"
import { PlayCircleIcon, SquareIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"
import type { VideoMeta, VoiceOptions, VoicePresetId } from "@/lib/video/types"
import {
  DEFAULT_INTENSITY,
  MAX_INTENSITY,
  MIN_INTENSITY,
  VOICE_PRESET_INFO,
} from "@/lib/video/voice"

interface VoicePanelProps {
  video: VideoMeta
  value: VoiceOptions
  onChange: (next: VoiceOptions) => void
  /** 미리 듣기를 어디서 뽑을지. 보통 지금 보고 있는 재생 위치. */
  previewStart: number
}

export function VoicePanel({ video, value, onChange, previewStart }: VoicePanelProps) {
  const audioRef = React.useRef<HTMLAudioElement | null>(null)
  const [previewing, setPreviewing] = React.useState(false)
  const [previewError, setPreviewError] = React.useState<string | null>(null)

  React.useEffect(() => {
    const audio = audioRef.current
    return () => {
      audio?.pause()
    }
  }, [])

  const stopPreview = React.useCallback(() => {
    audioRef.current?.pause()
    setPreviewing(false)
  }, [])

  const playPreview = React.useCallback(async () => {
    setPreviewError(null)
    const params = new URLSearchParams({
      preset: value.preset,
      intensity: String(value.intensity),
      start: previewStart.toFixed(2),
    })
    const url = `/api/videos/${video.id}/voice-preview?${params.toString()}`

    audioRef.current ??= new Audio()
    const audio = audioRef.current
    audio.src = url
    audio.onended = () => setPreviewing(false)
    audio.onerror = () => {
      setPreviewing(false)
      setPreviewError("미리 듣기를 만들지 못했습니다.")
    }

    try {
      setPreviewing(true)
      await audio.play()
    } catch {
      setPreviewing(false)
      setPreviewError("브라우저가 재생을 막았습니다. 다시 눌러보세요.")
    }
  }, [previewStart, value.intensity, value.preset, video.id])

  // 프리셋이나 강도가 바뀌면 이전 미리 듣기는 의미가 없다.
  React.useEffect(() => {
    stopPreview()
  }, [value.preset, value.intensity, stopPreview])

  const selected = VOICE_PRESET_INFO.find((preset) => preset.id === value.preset)

  return (
    <div className="space-y-4">
      {!video.hasAudio ? (
        <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
          이 영상에는 오디오 트랙이 없어 음성 변조를 적용할 수 없습니다.
        </p>
      ) : null}

      <fieldset disabled={!video.hasAudio} className="space-y-4 disabled:opacity-60">
        <div className="grid grid-cols-2 gap-2">
          {VOICE_PRESET_INFO.map((preset) => {
            const active = preset.id === value.preset
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ ...value, preset: preset.id as VoicePresetId })}
                className={cn(
                  "rounded-md border px-3 py-2 text-left text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-hidden",
                  active
                    ? "border-primary bg-primary/10 font-medium"
                    : "hover:border-foreground/25 hover:bg-muted/50"
                )}
              >
                {preset.label}
              </button>
            )
          })}
        </div>

        {selected ? (
          <p className="text-sm text-muted-foreground">{selected.description}</p>
        ) : null}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="voice-intensity">변조 강도</Label>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {value.intensity}%
            </span>
          </div>
          <Slider
            id="voice-intensity"
            min={MIN_INTENSITY}
            max={MAX_INTENSITY}
            step={5}
            disabled={selected?.adjustable === false}
            value={[value.intensity]}
            onValueChange={([intensity]) => onChange({ ...value, intensity })}
            aria-label="음성 변조 강도"
          />
          <p className="text-xs text-muted-foreground">
            {DEFAULT_INTENSITY}%가 프리셋 기본값입니다. 낮추면 원본에 가까워지고, 높이면 과장됩니다.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={previewing ? stopPreview : playPreview}
            disabled={!video.hasAudio || value.preset === "none"}
          >
            {previewing ? <SquareIcon /> : <PlayCircleIcon />}
            {previewing ? "멈추기" : "6초 미리 듣기"}
          </Button>
          <span className="text-xs text-muted-foreground">
            지금 재생 위치에서 뽑아 들려줍니다.
          </span>
        </div>

        {previewError ? (
          <p className="text-xs text-destructive" role="alert">
            {previewError}
          </p>
        ) : null}
      </fieldset>
    </div>
  )
}
