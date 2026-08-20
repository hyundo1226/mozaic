/**
 * 자막 생성.
 *
 * STT가 돌려준 세그먼트를 화면에 구울 ASS 자막과, 사용자가 따로 받아 고칠 수 있는
 * SRT 파일로 바꾼다.
 */

import type { SubtitleStyleId, TranscriptSegment } from "./types";

/** 자막에 쓸 글꼴. 컨테이너/서버에 설치된 이름과 맞아야 한다. */
export const SUBTITLE_FONT =
  process.env.MOZAIC_SUBTITLE_FONT?.trim() || "Noto Sans CJK KR";

export const MIN_FONT_SCALE = 0.6;
export const MAX_FONT_SCALE = 1.8;
export const DEFAULT_FONT_SCALE = 1;
export const DEFAULT_MAX_CHARS_PER_LINE = 22;

export interface SubtitleStylePreset {
  id: SubtitleStyleId;
  label: string;
  description: string;
}

export const SUBTITLE_STYLES: SubtitleStylePreset[] = [
  {
    id: "geuari",
    label: "시사 프로그램",
    description: "굵은 흰 글씨에 두꺼운 검은 테두리. 어떤 배경에서도 읽힙니다.",
  },
  {
    id: "yellow",
    label: "제보자 강조",
    description: "노란 글씨. 인터뷰 발언을 구분해서 보여줄 때.",
  },
  {
    id: "box",
    label: "검은 박스",
    description: "반투명 검은 띠 위에 글씨. 배경이 복잡한 영상에 적합합니다.",
  },
  {
    id: "minimal",
    label: "미니멀",
    description: "얇은 테두리에 작은 글씨. 화면을 덜 가립니다.",
  },
];

/** ASS 색상은 &HAABBGGRR 순서다. */
const ASS_WHITE = "&H00FFFFFF";
const ASS_BLACK = "&H00000000";
const ASS_YELLOW = "&H0000FFFF";
const ASS_BOX_BG = "&H96000000"; // 약 60% 불투명한 검정

interface StyleSpec {
  primary: string;
  outline: string;
  back: string;
  /** 1 = 테두리 + 그림자, 3 = 불투명 박스 */
  borderStyle: 1 | 3;
  outlineWidth: number;
  shadow: number;
  bold: boolean;
  /** 영상 높이 대비 글자 크기 비율. */
  sizeRatio: number;
  /** 영상 높이 대비 아래 여백 비율. */
  marginRatio: number;
}

const STYLE_SPECS: Record<SubtitleStyleId, StyleSpec> = {
  geuari: {
    primary: ASS_WHITE,
    outline: ASS_BLACK,
    back: ASS_BLACK,
    borderStyle: 1,
    outlineWidth: 3.4,
    shadow: 1.6,
    bold: true,
    sizeRatio: 0.058,
    marginRatio: 0.055,
  },
  yellow: {
    primary: ASS_YELLOW,
    outline: ASS_BLACK,
    back: ASS_BLACK,
    borderStyle: 1,
    outlineWidth: 3.4,
    shadow: 1.6,
    bold: true,
    sizeRatio: 0.058,
    marginRatio: 0.055,
  },
  box: {
    primary: ASS_WHITE,
    outline: ASS_BOX_BG,
    back: ASS_BOX_BG,
    borderStyle: 3,
    outlineWidth: 1.2,
    shadow: 0,
    bold: true,
    sizeRatio: 0.054,
    marginRatio: 0.06,
  },
  minimal: {
    primary: ASS_WHITE,
    outline: ASS_BLACK,
    back: ASS_BLACK,
    borderStyle: 1,
    outlineWidth: 1.6,
    shadow: 0.6,
    bold: false,
    sizeRatio: 0.045,
    marginRatio: 0.05,
  },
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** 0:00:01.23 형태. ASS는 센티초까지만 쓴다. */
export function formatAssTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  const cs = Math.round((total - Math.floor(total)) * 100);
  // 반올림이 100이 되면 초를 올린다.
  if (cs === 100) return formatAssTime(Math.floor(total) + 1);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

/** 00:00:01,230 형태 (SRT). */
export function formatSrtTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  const ms = Math.round((total - Math.floor(total)) * 1000);
  if (ms === 1000) return formatSrtTime(Math.floor(total) + 1);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/**
 * 한 줄이 `maxChars`를 넘지 않게 나눈다.
 *
 * 띄어쓰기에서 끊는 것을 우선하되, 한국어에는 띄어쓰기 없이 길게 이어지는 구간이 있어서
 * 그럴 때는 글자 수로 자른다.
 */
export function wrapText(text: string, maxChars: number): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const limit = Math.max(6, Math.floor(maxChars));
  if (normalized.length <= limit) return [normalized];

  const lines: string[] = [];
  let current = "";

  for (const word of normalized.split(" ")) {
    // 단어 하나가 이미 한 줄보다 길면 글자 수로 쪼갠다.
    if (word.length > limit) {
      if (current) {
        lines.push(current);
        current = "";
      }
      for (let i = 0; i < word.length; i += limit) {
        const piece = word.slice(i, i + limit);
        if (piece.length === limit) lines.push(piece);
        else current = piece;
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current) lines.push(current);
  return lines;
}

/** ASS 본문에서 특별한 뜻을 갖는 문자를 없앤다. */
function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, "＼")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/\r?\n/g, " ");
}

export interface AssOptions {
  style: SubtitleStyleId;
  fontScale: number;
  maxCharsPerLine: number;
  width: number;
  height: number;
}

/** 세그먼트를 ASS 자막 파일 내용으로 만든다. */
export function buildAss(segments: TranscriptSegment[], options: AssOptions): string {
  const spec = STYLE_SPECS[options.style] ?? STYLE_SPECS.geuari;
  const scale = clamp(options.fontScale, MIN_FONT_SCALE, MAX_FONT_SCALE);
  const fontSize = Math.max(12, Math.round(options.height * spec.sizeRatio * scale));
  const marginV = Math.max(8, Math.round(options.height * spec.marginRatio));
  const marginH = Math.max(12, Math.round(options.width * 0.06));
  const bold = spec.bold ? -1 : 0;

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: None",
    `PlayResX: ${Math.round(options.width)}`,
    `PlayResY: ${Math.round(options.height)}`,
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour," +
      " Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline," +
      " Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${SUBTITLE_FONT},${fontSize},${spec.primary},${ASS_WHITE},${spec.outline},` +
      `${spec.back},${bold},0,0,0,100,100,0,0,${spec.borderStyle},${spec.outlineWidth},` +
      `${spec.shadow},2,${marginH},${marginH},${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = segments
    .map((segment) => {
      const lines = wrapText(escapeAssText(segment.text), options.maxCharsPerLine);
      if (lines.length === 0) return null;
      const end = Math.max(segment.end, segment.start + 0.3);
      return (
        `Dialogue: 0,${formatAssTime(segment.start)},${formatAssTime(end)},Default,,0,0,0,,` +
        lines.join("\\N")
      );
    })
    .filter((line): line is string => line !== null);

  return `${[...header, ...events].join("\n")}\n`;
}

/** 세그먼트를 SRT 파일 내용으로 만든다. */
export function buildSrt(segments: TranscriptSegment[], maxCharsPerLine = DEFAULT_MAX_CHARS_PER_LINE): string {
  const blocks: string[] = [];
  let index = 1;

  for (const segment of segments) {
    const lines = wrapText(segment.text, maxCharsPerLine);
    if (lines.length === 0) continue;
    const end = Math.max(segment.end, segment.start + 0.3);
    blocks.push(
      `${index}\n${formatSrtTime(segment.start)} --> ${formatSrtTime(end)}\n${lines.join("\n")}`,
    );
    index += 1;
  }

  return blocks.length > 0 ? `${blocks.join("\n\n")}\n` : "";
}
