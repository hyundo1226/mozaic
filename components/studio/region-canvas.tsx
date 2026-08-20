"use client"

import * as React from "react"

import { blurSigmaFor, pixelGrid } from "@/lib/video/mosaic"
import { isActiveAt, positionAt } from "@/lib/video/geometry"
import type { MosaicRegion, VideoMeta } from "@/lib/video/types"
import { cn } from "@/lib/utils"

/** 드래그로 새 영역을 만들 때 이보다 작으면 클릭으로 보고 버린다. */
const MIN_DRAW_FRACTION = 0.01

interface RegionCanvasProps {
  video: VideoMeta
  regions: MosaicRegion[]
  strength: number
  selectedId: string | null
  currentTime: number
  /** 드래그로 새 영역을 그렸을 때. 좌표는 정규화 값이다. */
  onCreate: (rect: { x: number; y: number; width: number; height: number }) => void
  onSelect: (id: string | null) => void
  /** 선택된 영역을 현재 시각에서 이 위치로 옮겼을 때. */
  onMove: (id: string, point: { x: number; y: number }) => void
  onResize: (id: string, size: { width: number; height: number }) => void
  videoRef: React.RefObject<HTMLVideoElement | null>
}

type DragMode =
  | { kind: "draw"; startX: number; startY: number }
  | { kind: "move"; id: string; offsetX: number; offsetY: number }
  | { kind: "resize"; id: string; anchorX: number; anchorY: number }

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export function RegionCanvas({
  video,
  regions,
  strength,
  selectedId,
  currentTime,
  onCreate,
  onSelect,
  onMove,
  onResize,
  videoRef,
}: RegionCanvasProps) {
  const frameRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const scratchRef = React.useRef<HTMLCanvasElement | null>(null)
  const dragRef = React.useRef<DragMode | null>(null)

  const [draft, setDraft] = React.useState<{
    x: number
    y: number
    width: number
    height: number
  } | null>(null)

  // 미리보기를 그리는 쪽은 매 프레임 도는 rAF 루프라서, 최신 props를 ref로 넘겨준다.
  const drawStateRef = React.useRef({ regions, strength })
  drawStateRef.current = { regions, strength }

  /** 현재 재생 위치의 모자이크 모습을 캔버스에 그린다. */
  const paint = React.useCallback(() => {
    const canvas = canvasRef.current
    const element = videoRef.current
    const frame = frameRef.current
    if (!canvas || !element || !frame) return

    const bounds = frame.getBoundingClientRect()
    if (bounds.width < 1 || bounds.height < 1) return

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pixelWidth = Math.round(bounds.width * dpr)
    const pixelHeight = Math.round(bounds.height * dpr)
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth
      canvas.height = pixelHeight
    }

    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, bounds.width, bounds.height)

    // 영상이 아직 첫 프레임을 못 받았으면 그릴 것이 없다.
    if (element.readyState < 2) return

    const time = element.currentTime
    const { regions: currentRegions, strength: currentStrength } = drawStateRef.current

    for (const region of currentRegions) {
      if (!isActiveAt(region, time)) continue

      const point = positionAt(region, time)
      const sx = point.x * video.width
      const sy = point.y * video.height
      const sw = Math.max(1, region.width * video.width)
      const sh = Math.max(1, region.height * video.height)

      const dx = point.x * bounds.width
      const dy = point.y * bounds.height
      const dw = Math.max(1, region.width * bounds.width)
      const dh = Math.max(1, region.height * bounds.height)
      const value = region.strength ?? currentStrength

      if (region.style === "black") {
        ctx.fillStyle = "#000"
        ctx.fillRect(dx, dy, dw, dh)
        continue
      }

      if (region.style === "blur") {
        const sigmaVideo = blurSigmaFor(value, Math.min(sw, sh))
        // 시그마는 영상 픽셀 기준이라 화면 크기에 맞춰 환산한다.
        const sigmaScreen = (sigmaVideo * bounds.width) / video.width
        ctx.save()
        ctx.beginPath()
        ctx.rect(dx, dy, dw, dh)
        ctx.clip()
        ctx.filter = `blur(${sigmaScreen.toFixed(2)}px)`
        ctx.drawImage(element, sx, sy, sw, sh, dx, dy, dw, dh)
        ctx.restore()
        continue
      }

      // 픽셀 모자이크: 서버와 같은 칸 수로 줄였다가 최근접 이웃으로 되키운다.
      const { cols, rows } = pixelGrid(value, sw, sh)
      scratchRef.current ??= document.createElement("canvas")
      const scratch = scratchRef.current
      scratch.width = cols
      scratch.height = rows
      const scratchCtx = scratch.getContext("2d")
      if (!scratchCtx) continue
      scratchCtx.clearRect(0, 0, cols, rows)
      scratchCtx.drawImage(element, sx, sy, sw, sh, 0, 0, cols, rows)

      ctx.imageSmoothingEnabled = false
      ctx.drawImage(scratch, 0, 0, cols, rows, dx, dy, dw, dh)
      ctx.imageSmoothingEnabled = true
    }
  }, [video.width, video.height, videoRef])

  // 재생 중에는 매 프레임, 멈춰 있을 때는 상태가 바뀔 때만 다시 그린다.
  React.useEffect(() => {
    let raf = 0
    const loop = () => {
      paint()
      raf = requestAnimationFrame(loop)
    }

    const element = videoRef.current
    const start = () => {
      if (!raf) raf = requestAnimationFrame(loop)
    }
    const stop = () => {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      paint()
    }

    element?.addEventListener("play", start)
    element?.addEventListener("pause", stop)
    element?.addEventListener("seeked", paint)
    element?.addEventListener("loadeddata", paint)

    if (element && !element.paused) start()
    else paint()

    return () => {
      if (raf) cancelAnimationFrame(raf)
      element?.removeEventListener("play", start)
      element?.removeEventListener("pause", stop)
      element?.removeEventListener("seeked", paint)
      element?.removeEventListener("loadeddata", paint)
    }
  }, [paint, videoRef])

  React.useEffect(() => {
    paint()
  }, [paint, regions, strength, currentTime])

  React.useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const observer = new ResizeObserver(() => paint())
    observer.observe(frame)
    return () => observer.disconnect()
  }, [paint])

  const pointFromEvent = React.useCallback((event: React.PointerEvent) => {
    const bounds = frameRef.current?.getBoundingClientRect()
    if (!bounds) return { x: 0, y: 0 }
    return {
      x: clamp01((event.clientX - bounds.left) / bounds.width),
      y: clamp01((event.clientY - bounds.top) / bounds.height),
    }
  }, [])

  const handleBackgroundDown = React.useCallback(
    (event: React.PointerEvent) => {
      if (event.button !== 0) return
      const point = pointFromEvent(event)
      dragRef.current = { kind: "draw", startX: point.x, startY: point.y }
      setDraft({ x: point.x, y: point.y, width: 0, height: 0 })
      onSelect(null)
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    [onSelect, pointFromEvent]
  )

  const handleMove = React.useCallback(
    (event: React.PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const point = pointFromEvent(event)

      if (drag.kind === "draw") {
        setDraft({
          x: Math.min(drag.startX, point.x),
          y: Math.min(drag.startY, point.y),
          width: Math.abs(point.x - drag.startX),
          height: Math.abs(point.y - drag.startY),
        })
        return
      }

      if (drag.kind === "move") {
        onMove(drag.id, {
          x: clamp01(point.x - drag.offsetX),
          y: clamp01(point.y - drag.offsetY),
        })
        return
      }

      onResize(drag.id, {
        width: clamp01(point.x - drag.anchorX),
        height: clamp01(point.y - drag.anchorY),
      })
    },
    [onMove, onResize, pointFromEvent]
  )

  const handleUp = React.useCallback(
    (event: React.PointerEvent) => {
      const drag = dragRef.current
      dragRef.current = null
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
      if (drag?.kind !== "draw") return

      const rect = draft
      setDraft(null)
      if (!rect) return
      if (rect.width < MIN_DRAW_FRACTION || rect.height < MIN_DRAW_FRACTION) return
      onCreate(rect)
    },
    [draft, onCreate]
  )

  return (
    <div
      ref={frameRef}
      className="relative w-full overflow-hidden rounded-lg bg-black"
      style={{ aspectRatio: `${video.width} / ${video.height}` }}
    >
      <video
        ref={videoRef}
        src={`/api/videos/${video.id}/stream`}
        className="absolute inset-0 size-full object-contain"
        playsInline
        preload="auto"
      />
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 size-full"
        aria-hidden
      />

      <div
        className="absolute inset-0 cursor-crosshair touch-none"
        onPointerDown={handleBackgroundDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        role="application"
        aria-label="모자이크 영역 편집 화면. 끌어서 영역을 만들고, 만든 영역을 끌어 위치를 옮깁니다."
      >
        {regions.map((region, index) => {
          const point = positionAt(region, currentTime)
          const active = isActiveAt(region, currentTime)
          const selected = region.id === selectedId

          return (
            <div
              key={region.id}
              className={cn(
                // 영상 위에 얹히므로 테마 색 대신 어떤 배경에서도 보이는 색을 쓴다.
                "absolute border-2 shadow-[0_0_0_1px_rgba(0,0,0,0.6)] transition-colors",
                selected
                  ? "border-amber-400 bg-amber-400/10"
                  : "border-white/80 bg-white/5 hover:border-white",
                !active && "border-dashed opacity-40"
              )}
              style={{
                left: `${point.x * 100}%`,
                top: `${point.y * 100}%`,
                width: `${region.width * 100}%`,
                height: `${region.height * 100}%`,
                cursor: "move",
              }}
              onPointerDown={(event) => {
                if (event.button !== 0) return
                event.stopPropagation()
                const p = pointFromEvent(event)
                dragRef.current = {
                  kind: "move",
                  id: region.id,
                  offsetX: p.x - point.x,
                  offsetY: p.y - point.y,
                }
                onSelect(region.id)
                event.currentTarget.parentElement?.setPointerCapture(event.pointerId)
              }}
            >
              {/* 화면 맨 위에 붙은 영역에서도 잘리지 않도록 박스 안쪽에 붙인다. */}
              <span className="pointer-events-none absolute top-0 left-0 rounded-br bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">
                {region.label || `영역 ${index + 1}`}
              </span>

              {selected ? (
                <button
                  type="button"
                  aria-label="영역 크기 조절"
                  className="absolute -right-1.5 -bottom-1.5 size-3.5 cursor-nwse-resize rounded-sm border border-black/60 bg-amber-400"
                  onPointerDown={(event) => {
                    event.stopPropagation()
                    dragRef.current = {
                      kind: "resize",
                      id: region.id,
                      anchorX: point.x,
                      anchorY: point.y,
                    }
                    event.currentTarget
                      .closest<HTMLElement>("[role=application]")
                      ?.setPointerCapture(event.pointerId)
                  }}
                />
              ) : null}
            </div>
          )
        })}

        {draft ? (
          <div
            className="pointer-events-none absolute border-2 border-dashed border-primary bg-primary/10"
            style={{
              left: `${draft.x * 100}%`,
              top: `${draft.y * 100}%`,
              width: `${draft.width * 100}%`,
              height: `${draft.height * 100}%`,
            }}
          />
        ) : null}
      </div>
    </div>
  )
}
