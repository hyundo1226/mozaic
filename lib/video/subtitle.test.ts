import { describe, expect, it } from "vitest";

import {
  buildAss,
  buildSrt,
  formatAssTime,
  formatSrtTime,
  SUBTITLE_STYLES,
  wrapText,
} from "./subtitle";
import type { TranscriptSegment } from "./types";

const SEGMENTS: TranscriptSegment[] = [
  { start: 0.4, end: 2.6, text: "제보자의 신원 보호를 위해 음성을 변조하였습니다" },
  { start: 2.8, end: 5.2, text: "그날 밤 무슨 일이 있었는지 확인해 보겠습니다" },
];

const ASS_OPTIONS = {
  style: "geuari" as const,
  fontScale: 1,
  maxCharsPerLine: 22,
  width: 1920,
  height: 1080,
};

describe("formatAssTime", () => {
  it("시:분:초.센티초 로 적는다", () => {
    expect(formatAssTime(0)).toBe("0:00:00.00");
    expect(formatAssTime(3661.25)).toBe("1:01:01.25");
  });

  it("음수는 0으로 본다", () => {
    expect(formatAssTime(-3)).toBe("0:00:00.00");
  });

  it("반올림이 100센티초가 되면 초를 올린다", () => {
    expect(formatAssTime(1.999)).toBe("0:00:02.00");
  });
});

describe("formatSrtTime", () => {
  it("시:분:초,밀리초 로 적는다", () => {
    expect(formatSrtTime(0)).toBe("00:00:00,000");
    expect(formatSrtTime(3661.25)).toBe("01:01:01,250");
  });

  it("반올림이 1000밀리초가 되면 초를 올린다", () => {
    expect(formatSrtTime(1.9999)).toBe("00:00:02,000");
  });
});

describe("wrapText", () => {
  it("짧은 줄은 그대로 둔다", () => {
    expect(wrapText("안녕하세요", 20)).toEqual(["안녕하세요"]);
  });

  it("띄어쓰기에서 끊는다", () => {
    expect(wrapText("가나다 라마바 사아자", 6)).toEqual(["가나다", "라마바", "사아자"]);
    // 한 줄에 들어가면 굳이 끊지 않는다.
    expect(wrapText("가나다 라마바 사아자", 7)).toEqual(["가나다 라마바", "사아자"]);
  });

  it("한 줄보다 긴 단어는 글자 수로 쪼갠다", () => {
    expect(wrapText("가나다라마바사아자차카타", 6)).toEqual(["가나다라마바", "사아자차카타"]);
    expect(wrapText("가나다라마바사아자차카타", 8)).toEqual(["가나다라마바사아", "자차카타"]);
  });

  it("연속된 공백과 앞뒤 공백을 정리한다", () => {
    expect(wrapText("  가나  다라  ", 20)).toEqual(["가나 다라"]);
  });

  it("빈 문자열은 아무 줄도 만들지 않는다", () => {
    expect(wrapText("   ", 20)).toEqual([]);
  });

  it("한 줄 최소 길이는 6자로 보장한다", () => {
    expect(wrapText("가나다라마바사", 1)).toEqual(["가나다라마바", "사"]);
  });
});

describe("buildAss", () => {
  it("헤더에 영상 해상도를 그대로 넣는다", () => {
    const ass = buildAss(SEGMENTS, ASS_OPTIONS);
    expect(ass).toContain("PlayResX: 1920");
    expect(ass).toContain("PlayResY: 1080");
  });

  it("세그먼트마다 Dialogue 한 줄을 만든다", () => {
    const ass = buildAss(SEGMENTS, ASS_OPTIONS);
    expect(ass.match(/^Dialogue: /gm)).toHaveLength(2);
    expect(ass).toContain("Dialogue: 0,0:00:00.40,0:00:02.60,Default,,0,0,0,,");
  });

  it("줄바꿈은 ASS 문법인 \\N으로 넣는다", () => {
    const ass = buildAss(SEGMENTS, { ...ASS_OPTIONS, maxCharsPerLine: 10 });
    expect(ass).toContain("\\N");
  });

  it("중괄호는 태그로 해석되지 않게 바꾼다", () => {
    const ass = buildAss([{ start: 0, end: 1, text: "{\\fs40}공격" }], ASS_OPTIONS);
    expect(ass).not.toContain("{\\fs40}");
    expect(ass).toContain("공격");
  });

  it("글자 크기는 영상 높이와 배율에 따라 커진다", () => {
    const small = buildAss(SEGMENTS, { ...ASS_OPTIONS, fontScale: 0.6 });
    const large = buildAss(SEGMENTS, { ...ASS_OPTIONS, fontScale: 1.8 });
    const sizeOf = (ass: string) => Number(/^Style: Default,[^,]+,(\d+),/m.exec(ass)![1]);
    expect(sizeOf(large)).toBeGreaterThan(sizeOf(small));
  });

  it("길이가 0인 세그먼트도 최소 시간은 보여준다", () => {
    const ass = buildAss([{ start: 1, end: 1, text: "짧게" }], ASS_OPTIONS);
    expect(ass).toContain("0:00:01.00,0:00:01.30");
  });

  it("모든 스타일이 유효한 Style 줄을 만든다", () => {
    for (const style of SUBTITLE_STYLES) {
      const ass = buildAss(SEGMENTS, { ...ASS_OPTIONS, style: style.id });
      expect(ass).toMatch(/^Style: Default,/m);
      expect(ass).toContain("[V4+ Styles]");
    }
  });

  it("빈 세그먼트는 Dialogue를 만들지 않는다", () => {
    const ass = buildAss([{ start: 0, end: 1, text: "   " }], ASS_OPTIONS);
    expect(ass).not.toContain("Dialogue:");
  });
});

describe("buildSrt", () => {
  it("번호 · 시간 · 본문 순서로 쓴다", () => {
    const srt = buildSrt(SEGMENTS);
    expect(srt.startsWith("1\n00:00:00,400 --> 00:00:02,600\n")).toBe(true);
    expect(srt).toContain("\n\n2\n");
  });

  it("내용이 없으면 빈 문자열이다", () => {
    expect(buildSrt([])).toBe("");
    expect(buildSrt([{ start: 0, end: 1, text: "  " }])).toBe("");
  });

  it("건너뛴 세그먼트가 있어도 번호는 이어진다", () => {
    const srt = buildSrt([
      { start: 0, end: 1, text: "하나" },
      { start: 1, end: 2, text: "" },
      { start: 2, end: 3, text: "둘" },
    ]);
    expect(srt).toContain("1\n");
    expect(srt).toContain("2\n");
    expect(srt).not.toContain("3\n");
  });
});
