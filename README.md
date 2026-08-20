# 영상 익명화 스튜디오

영상을 올리면 **모자이크 · 음성 변조 · 자막**을 한 번에 입혀 내려받는 웹 서비스.
제보 영상이나 인터뷰를 공개하기 전에 세 가지를 각각 다른 편집 도구에서 하지 않아도 되게 만든 도구입니다.

![Next.js](https://img.shields.io/badge/Next.js-16-000000)
![React](https://img.shields.io/badge/React-19-149ECA)
![ffmpeg](https://img.shields.io/badge/ffmpeg-required-007808)

## 무엇을 하나

| 기능 | 내용 |
|---|---|
| **모자이크** | 화면을 끌어 가릴 영역을 지정합니다. 강도 슬라이더(0~100), 스타일 3종(픽셀 · 블러 · 검은 박스), 영역별 강도 개별 지정, 표시 구간 지정, 움직이는 대상을 따라가는 추적점 |
| **음성 변조** | 프리셋 12종(제보자 저음/고음 · 중저음 · 밝은 톤 · 로봇 · 괴물 · 전화 · 헬륨 · 유령 · 흔들림 · 무전기 · 원본) + 강도 슬라이더 + 6초 미리 듣기 |
| **자막** | Whisper로 음성을 받아써서 영상에 굽습니다. 스타일 4종, 글자 크기, 한 줄 글자 수, SRT 내려받기 |
| **미리 뽑기** | 앞 15초만 빠르게 처리해 설정을 확인합니다 |

편집기 안에서 모자이크가 **실시간으로 그려집니다.** 강도를 옮기면 화면이 바로 바뀌므로,
끝까지 처리해보고 나서야 너무 곱거나 거칠다는 것을 알게 되는 일이 없습니다.

## 준비물

| 도구 | 필수 | 없으면 |
|---|---|---|
| [Bun](https://bun.sh) | ✅ | 실행 불가 |
| ffmpeg / ffprobe | ✅ | 아무 것도 처리하지 못함 |
| 한국어 글꼴 (예: `fonts-noto-cjk`) | 자막용 | 자막이 네모로 깨짐 |
| Python 3 + `faster-whisper` | 자막용 | 자동 자막만 꺼짐 (모자이크·변조는 정상) |

```bash
# Debian / Ubuntu
sudo apt-get install -y ffmpeg fonts-noto-cjk python3-pip
pip install faster-whisper
```

ffmpeg는 `rubberband` 필터가 있는 빌드를 권합니다. 있으면 길이를 유지한 채 피치만 바꾸고,
포먼트를 보존해 훨씬 자연스럽게 들립니다. 없으면 `asetrate` + `atempo` 경로로 자동으로 넘어갑니다.

## 시작하기

```bash
bun install
bun dev
```

[http://localhost:3000](http://localhost:3000)

준비물이 갖춰졌는지는 `GET /api/health`로 확인할 수 있습니다.

```bash
curl -s localhost:3000/api/health
# {"ffmpeg":true,"rubberband":true,"transcription":true}
```

### Docker

ffmpeg · 한국어 글꼴 · faster-whisper가 모두 들어 있는 이미지를 만듭니다.

```bash
docker build -t mozaic .
docker run -p 3000:3000 -v mozaic-data:/data mozaic
```

## 설정

모든 설정은 환경 변수입니다. 전체 목록과 기본값은 [`.env.example`](.env.example)에 있습니다.
자주 만지게 되는 것들:

```bash
MOZAIC_WHISPER_MODEL=small        # tiny·base·small·medium·large-v3 또는 모델 디렉터리 경로
MOZAIC_VIDEO_CRF=20               # 낮을수록 고화질·큰 파일
MOZAIC_MAX_UPLOAD_MB=1024
MOZAIC_STORAGE_DIR=/var/lib/mozaic
```

네트워크가 막힌 곳에 배포한다면 Whisper 모델을 미리 받아 `MOZAIC_WHISPER_MODEL`에 경로로 지정하세요.
모델을 못 받아도 처리는 끝까지 진행되고, 결과 화면에 "자막은 넣지 못했습니다"라고 알려줍니다.

## 어떻게 동작하나

자막을 굽는 것도 모자이크를 씌우는 것도 재인코딩이 필요합니다. 순서대로 하면 화질이 두 번 깎이므로,
앞 단계에서 재료를 모두 준비한 뒤 **마지막에 ffmpeg 한 번**으로 셋을 동시에 굽습니다.

```
probe → 오디오 추출 → Whisper 전사 → ASS 자막 생성
                                        ↓
        [모자이크 filtergraph + ass 자막 + 변조 오디오] → 단 한 번의 인코딩 → MP4
```

모자이크는 프레임을 직접 만지지 않고 filtergraph로 표현합니다. 영역 하나당 이런 모양입니다.

```
[src]crop=W:H:x(t):y(t),scale=W/b:H/b:neighbor,scale=W:H:neighbor[mask]
[base][mask]overlay=x=x(t):y=y(t):enable='between(t,start,end)'
```

`x(t)`·`y(t)`는 추적점을 중첩 `if()`로 펼친 선형 보간식이라, 대상이 움직여도 따라갑니다.
편집기 미리보기도 [같은 보간 규칙](lib/video/geometry.ts)과 [같은 블록 계산](lib/video/mosaic.ts)을 쓰기 때문에
화면에서 본 것과 결과물이 어긋나지 않습니다.

더 자세한 설계 의도는 [`docs/specs/video-anonymizer/spec.md`](docs/specs/video-anonymizer/spec.md)에 있습니다.

## 구조

```
app/
  page.tsx                     편집 화면
  api/videos/                  업로드 · 원본 스트리밍 · 음성 미리 듣기
  api/jobs/                    처리 시작 · 진행률 · 결과 내려받기
  api/health/                  외부 도구 점검
components/studio/             업로드 · 편집 캔버스 · 영역 목록 · 설정 패널 · 결과
lib/video/
  mosaic.ts                    모자이크 filtergraph 생성
  voice.ts                     음성 변조 프리셋 12종
  subtitle.ts                  ASS · SRT 생성
  geometry.ts                  추적점 보간 (서버·편집기 공용)
  pipeline.ts                  전체 처리 순서
  jobs.ts                      작업 큐와 상태
  transcribe.ts                Whisper 사이드카 호출
scripts/transcribe.py          faster-whisper 실행기
```

## 테스트

```bash
bun run test          # Vitest — 필터그래프 · 오디오 체인 · 자막 · 보간 · 옵션 검증
bun run test:e2e      # Playwright — 업로드부터 내려받기까지
```

`lib/video/pipeline.integration.test.ts`는 만들어낸 filtergraph를 **진짜 ffmpeg에 태워봅니다.**
표현식 이스케이프나 필터 파라미터 범위는 문자열만 봐서는 틀린 줄 모르기 때문입니다.
ffmpeg가 없는 환경에서는 통째로 건너뜁니다.

브라우저가 이미 설치된 환경에서는 경로를 알려주세요.

```bash
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium bun run test:e2e
```

## 알아두면 좋은 것

- **영역 크기는 재생 내내 고정입니다.** 위치만 움직입니다. ffmpeg의 `crop`이 프레임마다 다른
  출력 크기를 낼 수 없기 때문입니다. 대상이 커지거나 작아지면 넉넉하게 잡거나 영역을 나누세요.
- **작업 상태는 프로세스 메모리에 있습니다.** 단일 인스턴스 전제입니다. 여러 대로 늘릴 때
  갈아끼울 자리는 `lib/video/jobs.ts` 하나입니다.
- **브라우저가 못 트는 형식**(예: HEVC가 든 MKV)을 올리면 편집용 H.264 사본을 자동으로 만듭니다.
  처리는 언제나 원본으로 합니다.
- **자막이 실패해도 처리는 끝까지 갑니다.** 모자이크와 음성 변조가 본체이고 자막은 부가 기능입니다.

## 기술 스택

Next.js 16 (App Router) · React 19 · Tailwind CSS 4 · shadcn/ui · Vitest · Playwright · Bun · ffmpeg · faster-whisper

[Harness Engineering Template](https://github.com/hyundo1226/templateRepo)에서 시작했습니다.
