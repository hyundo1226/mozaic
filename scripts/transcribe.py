#!/usr/bin/env python3
"""오디오 파일을 받아 자막 세그먼트를 JSON으로 뱉는다.

Next.js 쪽 `lib/video/transcribe.ts`가 자식 프로세스로 이 스크립트를 부른다.
faster-whisper(CTranslate2)를 쓰며, 모델은 처음 실행할 때 한 번 내려받아 캐시한다.

사용법:
    python3 scripts/transcribe.py --audio a.wav --model small --language ko

출력(성공):
    {"ok": true, "language": "ko", "segments": [{"start": 0.0, "end": 1.2, "text": "..."}]}
출력(실패):
    {"ok": false, "error": "...", "hint": "..."}
"""

from __future__ import annotations

import argparse
import json
import sys


def fail(error: str, hint: str = "") -> None:
    json.dump({"ok": False, "error": error, "hint": hint}, sys.stdout, ensure_ascii=False)
    sys.stdout.write("\n")
    sys.stdout.flush()
    raise SystemExit(1)


def main() -> None:
    parser = argparse.ArgumentParser(description="faster-whisper 전사")
    parser.add_argument("--audio", required=True, help="16kHz mono WAV 경로")
    parser.add_argument("--model", default="small", help="Whisper 모델 크기 또는 경로")
    parser.add_argument("--language", default="ko", help="인식 언어. auto면 자동 판별")
    parser.add_argument("--device", default="auto")
    parser.add_argument("--compute-type", default="int8")
    parser.add_argument("--download-root", default="")
    args = parser.parse_args()

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        fail(
            "faster-whisper가 설치되어 있지 않습니다.",
            "pip install faster-whisper 를 실행한 뒤 다시 시도하세요.",
        )

    kwargs = {"device": args.device, "compute_type": args.compute_type}
    if args.download_root:
        kwargs["download_root"] = args.download_root

    try:
        model = WhisperModel(args.model, **kwargs)
    except Exception as exc:  # noqa: BLE001 - 원인을 그대로 사용자에게 전달한다
        fail(
            f"Whisper 모델 '{args.model}'을 불러오지 못했습니다: {exc}",
            "네트워크가 막혀 있으면 모델을 미리 받아 MOZAIC_WHISPER_MODEL에 경로로 지정하세요.",
        )

    language = None if args.language in ("", "auto") else args.language

    try:
        segments, info = model.transcribe(
            args.audio,
            language=language,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 400},
            beam_size=5,
            condition_on_previous_text=False,
        )
        result = [
            {"start": float(s.start), "end": float(s.end), "text": s.text.strip()}
            for s in segments
            if s.text and s.text.strip()
        ]
    except Exception as exc:  # noqa: BLE001
        fail(f"전사 중 오류가 발생했습니다: {exc}")

    json.dump(
        {"ok": True, "language": info.language, "segments": result},
        sys.stdout,
        ensure_ascii=False,
    )
    sys.stdout.write("\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
