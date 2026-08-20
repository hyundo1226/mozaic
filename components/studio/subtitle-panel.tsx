"use client"

import * as React from "react"
import { TriangleAlertIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import {
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  SUBTITLE_STYLES,
} from "@/lib/video/subtitle"
import type { SubtitleOptions, SubtitleStyleId, VideoMeta } from "@/lib/video/types"

interface SubtitlePanelProps {
  video: VideoMeta
  value: SubtitleOptions
  onChange: (next: SubtitleOptions) => void
  /** 서버에 음성 인식 환경이 갖춰져 있는지. */
  available: boolean
  unavailableHint?: string
}

const LANGUAGES = [
  { id: "ko", label: "한국어" },
  { id: "en", label: "영어" },
  { id: "ja", label: "일본어" },
  { id: "zh", label: "중국어" },
  { id: "auto", label: "자동 판별" },
]

/** 스타일별 미리보기. 실제 ASS 스타일과 눈으로 맞춰둔 근사치다. */
const PREVIEW_CLASS: Record<SubtitleStyleId, string> = {
  geuari: "font-bold text-white [text-shadow:_0_0_4px_#000,_1px_1px_0_#000,_-1px_-1px_0_#000,_1px_-1px_0_#000,_-1px_1px_0_#000]",
  yellow:
    "font-bold text-yellow-300 [text-shadow:_0_0_4px_#000,_1px_1px_0_#000,_-1px_-1px_0_#000,_1px_-1px_0_#000,_-1px_1px_0_#000]",
  box: "font-bold text-white bg-black/60 px-2 py-0.5 rounded-xs",
  minimal: "text-white [text-shadow:_0_1px_2px_#000]",
}

export function SubtitlePanel({
  video,
  value,
  onChange,
  available,
  unavailableHint,
}: SubtitlePanelProps) {
  const disabled = !video.hasAudio || !available

  return (
    <div className="space-y-4">
      {!video.hasAudio ? (
        <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
          오디오 트랙이 없어 자막을 만들 수 없습니다.
        </p>
      ) : null}

      {video.hasAudio && !available ? (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>자동 자막을 쓸 수 없습니다</AlertTitle>
          <AlertDescription>
            {unavailableHint ?? "서버에 음성 인식 환경이 준비되지 않았습니다."}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex items-center justify-between gap-4 rounded-md border p-3">
        <div>
          <Label htmlFor="subtitle-enabled" className="text-sm font-medium">
            자동 자막 넣기
          </Label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            음성을 받아써서 영상에 굽고, SRT 파일로도 내려받을 수 있습니다.
          </p>
        </div>
        <Switch
          id="subtitle-enabled"
          checked={value.enabled && !disabled}
          disabled={disabled}
          onCheckedChange={(enabled) => onChange({ ...value, enabled })}
        />
      </div>

      <fieldset disabled={disabled || !value.enabled} className="space-y-4 disabled:opacity-60">
        <div className="space-y-2">
          <Label>자막 모양</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {SUBTITLE_STYLES.map((style) => {
              const active = style.id === value.style
              return (
                <button
                  key={style.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ ...value, style: style.id })}
                  className={cn(
                    "rounded-md border p-2 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-hidden",
                    active ? "border-primary ring-1 ring-primary/30" : "hover:border-foreground/25"
                  )}
                >
                  <span className="flex h-10 items-end justify-center rounded-xs bg-neutral-700 px-1 pb-1">
                    <span className={cn("text-[11px] leading-tight", PREVIEW_CLASS[style.id])}>
                      제보자 음성입니다
                    </span>
                  </span>
                  <span className="mt-1.5 block text-xs font-medium">{style.label}</span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {style.description}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="subtitle-language">인식 언어</Label>
            <Select
              value={value.language}
              onValueChange={(language) => onChange({ ...value, language })}
            >
              <SelectTrigger id="subtitle-language" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGUAGES.map((language) => (
                  <SelectItem key={language.id} value={language.id}>
                    {language.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="subtitle-chars">한 줄 글자 수</Label>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {value.maxCharsPerLine}
              </span>
            </div>
            <Slider
              id="subtitle-chars"
              min={10}
              max={36}
              step={1}
              value={[value.maxCharsPerLine]}
              onValueChange={([maxCharsPerLine]) => onChange({ ...value, maxCharsPerLine })}
              aria-label="자막 한 줄 최대 글자 수"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="subtitle-size">글자 크기</Label>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {Math.round(value.fontScale * 100)}%
            </span>
          </div>
          <Slider
            id="subtitle-size"
            min={MIN_FONT_SCALE * 100}
            max={MAX_FONT_SCALE * 100}
            step={5}
            value={[Math.round(value.fontScale * 100)]}
            onValueChange={([percent]) => onChange({ ...value, fontScale: percent / 100 })}
            aria-label="자막 글자 크기"
          />
        </div>
      </fieldset>
    </div>
  )
}
