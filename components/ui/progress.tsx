"use client"

import * as React from "react"
import { Progress as ProgressPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={value}
      className={cn(
        "relative h-2 w-full overflow-hidden rounded-full bg-muted",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          "h-full w-full flex-1 bg-primary transition-transform duration-300 ease-out",
          // 진행률을 모를 때(value가 null)는 좌우로 흐르게 해서 멈춘 것처럼 보이지 않게 한다.
          value == null && "animate-pulse"
        )}
        style={{ transform: `translateX(-${100 - (value ?? 30)}%)` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
