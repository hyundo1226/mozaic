"use client"

import * as React from "react"
import { FilmIcon, UploadCloudIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"

interface UploadDropProps {
  onFile: (file: File) => void
  uploading: boolean
  percent: number
  error?: string
}

const ACCEPT = "video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v"

export function UploadDrop({ onFile, uploading, percent, error }: UploadDropProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = React.useState(false)

  const handleFiles = React.useCallback(
    (files: FileList | null) => {
      const file = files?.[0]
      if (file) onFile(file)
    },
    [onFile]
  )

  const handleDrop = React.useCallback(
    (event: React.DragEvent) => {
      event.preventDefault()
      setDragging(false)
      handleFiles(event.dataTransfer.files)
    },
    [handleFiles]
  )

  return (
    <div className="mx-auto w-full max-w-2xl">
      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "rounded-xl border-2 border-dashed p-10 text-center transition-colors",
          dragging ? "border-primary bg-primary/5" : "border-border bg-card"
        )}
      >
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-muted">
          {uploading ? (
            <FilmIcon className="size-6 text-muted-foreground" aria-hidden />
          ) : (
            <UploadCloudIcon className="size-6 text-muted-foreground" aria-hidden />
          )}
        </div>

        <h2 className="text-lg font-semibold">영상을 올려주세요</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          여기로 끌어다 놓거나 버튼을 눌러 파일을 고르세요. MP4 · MOV · MKV · WebM
        </p>

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={(event) => {
            handleFiles(event.target.files)
            // 같은 파일을 다시 골라도 change가 뜨도록 값을 비운다.
            event.target.value = ""
          }}
        />

        <Button
          type="button"
          className="mt-5"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? "올리는 중…" : "영상 선택"}
        </Button>

        {uploading ? (
          <div className="mt-6 space-y-2">
            <Progress value={percent} aria-label="업로드 진행률" />
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {percent}% 업로드됨
            </p>
          </div>
        ) : null}
      </div>

      {error ? (
        <Alert variant="destructive" className="mt-4">
          <AlertTitle>업로드하지 못했습니다</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
