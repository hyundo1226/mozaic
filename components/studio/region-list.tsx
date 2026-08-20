"use client"

import * as React from "react"
import { MapPinIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { formatTime, hasKeyframeAt, isActiveAt } from "@/lib/video/geometry"
import { DEFAULT_STRENGTH } from "@/lib/video/mosaic"
import type { MosaicRegion, MosaicStyle } from "@/lib/video/types"
import { cn } from "@/lib/utils"

const STYLE_LABELS: Record<MosaicStyle, string> = {
  pixelate: "픽셀 모자이크",
  blur: "흐리게",
  black: "검은 박스",
}

interface RegionListProps {
  regions: MosaicRegion[]
  selectedId: string | null
  currentTime: number
  duration: number
  globalStrength: number
  onSelect: (id: string) => void
  onUpdate: (id: string, patch: Partial<MosaicRegion>) => void
  onRemove: (id: string) => void
  onAddKeyframe: (id: string) => void
  onRemoveKeyframe: (id: string, time: number) => void
  onSeek: (time: number) => void
}

export function RegionList({
  regions,
  selectedId,
  currentTime,
  duration,
  globalStrength,
  onSelect,
  onUpdate,
  onRemove,
  onAddKeyframe,
  onRemoveKeyframe,
  onSeek,
}: RegionListProps) {
  if (regions.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        아직 지정한 영역이 없습니다. 위 화면에서 가리고 싶은 부분을 드래그해 보세요.
      </p>
    )
  }

  return (
    <ul className="space-y-3">
      {regions.map((region, index) => {
        const selected = region.id === selectedId
        const active = isActiveAt(region, currentTime)
        const overridden = region.strength !== undefined
        const keyed = hasKeyframeAt(region, currentTime)

        return (
          <li key={region.id}>
            <div
              className={cn(
                "rounded-lg border bg-card p-4 transition-colors",
                selected ? "border-primary ring-1 ring-primary/30" : "hover:border-foreground/20"
              )}
              onClick={() => onSelect(region.id)}
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="text-sm font-semibold hover:underline"
                  onClick={() => onSelect(region.id)}
                >
                  {region.label || `영역 ${index + 1}`}
                </button>
                <Badge variant={active ? "default" : "secondary"}>
                  {active ? "표시 중" : "숨김"}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  추적점 {region.keyframes.length}개
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="ml-auto text-muted-foreground hover:text-destructive"
                  aria-label={`${region.label || `영역 ${index + 1}`} 삭제`}
                  onClick={() => onRemove(region.id)}
                >
                  <Trash2Icon />
                </Button>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor={`style-${region.id}`}>가리는 방식</Label>
                  <Select
                    value={region.style}
                    onValueChange={(value) => onUpdate(region.id, { style: value as MosaicStyle })}
                  >
                    <SelectTrigger id={`style-${region.id}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(STYLE_LABELS) as MosaicStyle[]).map((style) => (
                        <SelectItem key={style} value={style}>
                          {STYLE_LABELS[style]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={`override-${region.id}`}>개별 강도</Label>
                    <Switch
                      id={`override-${region.id}`}
                      checked={overridden}
                      onCheckedChange={(checked) =>
                        onUpdate(region.id, {
                          strength: checked ? (region.strength ?? globalStrength) : undefined,
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <Slider
                      className="flex-1"
                      min={0}
                      max={100}
                      step={1}
                      disabled={!overridden || region.style === "black"}
                      value={[region.strength ?? globalStrength]}
                      onValueChange={([value]) => onUpdate(region.id, { strength: value })}
                      aria-label="이 영역의 모자이크 강도"
                    />
                    <span className="w-9 text-right font-mono text-xs tabular-nums text-muted-foreground">
                      {overridden ? (region.strength ?? DEFAULT_STRENGTH) : globalStrength}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <Label>표시 구간</Label>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {formatTime(region.start)} – {formatTime(region.end)}
                  </span>
                </div>
                <Slider
                  min={0}
                  max={Math.max(duration, 0.1)}
                  step={0.05}
                  value={[region.start, region.end]}
                  onValueChange={([start, end]) =>
                    onUpdate(region.id, { start: Math.min(start, end), end: Math.max(start, end) })
                  }
                  aria-label="모자이크를 보여줄 시간 구간"
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      onUpdate(region.id, {
                        start: Math.min(currentTime, region.end),
                      })
                    }
                  >
                    여기서 시작
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      onUpdate(region.id, {
                        end: Math.max(currentTime, region.start),
                      })
                    }
                  >
                    여기서 끝
                  </Button>
                </div>
              </div>

              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <Label>추적점</Label>
                  <Button
                    type="button"
                    variant={keyed ? "secondary" : "outline"}
                    size="sm"
                    onClick={() => onAddKeyframe(region.id)}
                  >
                    <PlusIcon />
                    현재 위치 기록
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  대상이 움직이면 다른 시각으로 이동해 박스를 옮기세요. 추적점 사이는 자동으로 이어집니다.
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {region.keyframes.map((keyframe) => (
                    <li key={`${region.id}-${keyframe.time}`}>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2 text-xs",
                          Math.abs(keyframe.time - currentTime) <= 0.05 && "border-primary text-primary"
                        )}
                      >
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 font-mono tabular-nums hover:underline"
                          onClick={() => onSeek(keyframe.time)}
                        >
                          <MapPinIcon className="size-3" aria-hidden />
                          {formatTime(keyframe.time)}
                        </button>
                        {region.keyframes.length > 1 ? (
                          <button
                            type="button"
                            aria-label={`${formatTime(keyframe.time)} 추적점 삭제`}
                            className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            onClick={() => onRemoveKeyframe(region.id, keyframe.time)}
                          >
                            <XIcon className="size-3" />
                          </button>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
