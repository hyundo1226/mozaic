/** 영상 익명화 파이프라인 전반에서 쓰는 타입 정의. */

/** 모자이크 영역이 특정 시각에 놓이는 위치. 좌표는 0~1로 정규화된 값이다. */
export interface Keyframe {
  /** 영상 시작으로부터의 초. */
  time: number;
  /** 영역 좌상단 x (0~1). */
  x: number;
  /** 영역 좌상단 y (0~1). */
  y: number;
}

export type MosaicStyle = "pixelate" | "blur" | "black";

/** 사용자가 직접 지정한 모자이크 영역 하나. */
export interface MosaicRegion {
  id: string;
  /** 화면에 표시할 이름. 비어 있으면 UI가 순번으로 채운다. */
  label?: string;
  /** 영역 너비 (0~1). 재생 내내 고정된다. */
  width: number;
  /** 영역 높이 (0~1). 재생 내내 고정된다. */
  height: number;
  /** 모자이크가 켜지는 시각(초). */
  start: number;
  /** 모자이크가 꺼지는 시각(초). */
  end: number;
  /** 시간순 추적점. 최소 1개. 2개 이상이면 사이를 선형 보간한다. */
  keyframes: Keyframe[];
  style: MosaicStyle;
  /** 0~100. 비우면 전역 강도를 따른다. */
  strength?: number;
}

export type VoicePresetId =
  | "none"
  | "informant-low"
  | "informant-high"
  | "deep"
  | "bright"
  | "robot"
  | "monster"
  | "telephone"
  | "helium"
  | "ghost"
  | "wobble"
  | "radio";

export type SubtitleStyleId = "geuari" | "yellow" | "box" | "minimal";

export interface SubtitleOptions {
  /** 자막을 영상에 구울지 여부. */
  enabled: boolean;
  style: SubtitleStyleId;
  /** 기준 글자 크기 대비 배율 (0.6~1.8). */
  fontScale: number;
  /** 인식 언어. "auto"면 Whisper가 추측한다. */
  language: string;
  /** 한 줄 최대 글자 수. 넘으면 줄바꿈한다. */
  maxCharsPerLine: number;
}

export interface VoiceOptions {
  preset: VoicePresetId;
  /** 퍼센트. 100이 프리셋 기본값이고, 낮추면 원본에 가까워진다 (20~150). */
  intensity: number;
}

export interface MosaicOptions {
  /** 영역별 강도가 없을 때 쓰는 전역 강도 (0~100). */
  strength: number;
  regions: MosaicRegion[];
}

export interface JobOptions {
  mosaic: MosaicOptions;
  voice: VoiceOptions;
  subtitle: SubtitleOptions;
  /** 지정하면 영상 앞부분만 이만큼(초) 처리해 빠르게 확인한다. */
  previewSeconds?: number;
}

export interface VideoMeta {
  id: string;
  filename: string;
  /** 초 단위 길이. */
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
  /** 원본을 브라우저가 그대로 재생할 수 있는지. 아니면 편집용 미리보기를 따로 만든다. */
  webPlayable: boolean;
  /** 원본을 그대로 내려줄 때 쓸 Content-Type. */
  mimeType: string;
}

export type JobStage =
  | "queued"
  | "extracting-audio"
  | "transcribing"
  | "modulating-voice"
  | "rendering"
  | "done"
  | "failed";

export interface JobProgress {
  stage: JobStage;
  /** 0~100. 전체 진행률. */
  percent: number;
  /** 사용자에게 보여줄 한 줄 설명. */
  message: string;
}

export interface JobState {
  id: string;
  videoId: string;
  options: JobOptions;
  progress: JobProgress;
  createdAt: number;
  finishedAt?: number;
  error?: string;
  /** 완료 시 결과물 정보. */
  result?: {
    /** 결과 영상 길이(초). */
    duration: number;
    sizeBytes: number;
    /** 자막이 만들어졌으면 세그먼트 수. */
    subtitleSegments?: number;
  };
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}
