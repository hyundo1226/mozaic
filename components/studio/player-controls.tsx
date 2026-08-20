"use client"

import * as React from "react"
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { formatTime } from "@/lib/video/geometry"

interface PlayerControlsProps {
  videoRef: React.RefObject<HTMLVideoElement | null>
  duration: number
  currentTime: number
  playing: boolean
  onSeek: (time: number) => void
}

/** 한 번에 건너뛰는 시간(초). 프레임 단위 조정이 필요할 만큼 정밀하진 않지만 충분히 미세하다. */
const STEP = 0.2

export function PlayerControls({
  videoRef,
  duration,
  currentTime,
  playing,
  onSeek,
}: PlayerControlsProps) {
  const togglePlay = React.useCallback(() => {
    const element = videoRef.current
    if (!element) return
    if (element.paused) void element.play()
    else element.pause()
  }, [videoRef])

  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={playing ? "일시정지" : "재생"}
        onClick={togglePlay}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="조금 뒤로"
        onClick={() => onSeek(Math.max(0, currentTime - STEP))}
      >
        <SkipBackIcon />
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="조금 앞으로"
        onClick={() => onSeek(Math.min(duration, currentTime + STEP))}
      >
        <SkipForwardIcon />
      </Button>

      <Slider
        className="mx-1 flex-1"
        min={0}
        max={Math.max(duration, 0.1)}
        step={0.05}
        value={[Math.min(currentTime, duration)]}
        onValueChange={([value]) => onSeek(value)}
        aria-label="재생 위치"
      />

      <span className="w-24 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
        {formatTime(currentTime)} / {formatTime(duration)}
      </span>
    </div>
  )
}
