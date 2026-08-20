import { Studio } from "@/components/studio/studio"

export default function Page() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight">영상 익명화 스튜디오</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          영상을 올리면 가릴 곳에 모자이크를 씌우고, 목소리를 바꾸고, 자막을 넣어 한 번에 내려받습니다.
        </p>
      </header>
      <Studio />
    </main>
  )
}
