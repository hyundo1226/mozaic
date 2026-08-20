/** 파일을 HTTP 응답으로 흘려보내는 헬퍼. Range 요청을 지원한다. */

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

export interface FileResponseOptions {
  contentType: string;
  /** 지정하면 Content-Disposition: attachment 로 내려준다. */
  downloadName?: string;
  /** Range 헤더 원문. 없으면 전체를 보낸다. */
  range?: string | null;
}

function parseRange(header: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return null;

  // "bytes=-500" 은 마지막 500바이트를 뜻한다.
  if (rawStart === "") {
    const length = Number(rawEnd);
    if (!Number.isFinite(length) || length <= 0) return null;
    return { start: Math.max(0, size - length), end: size - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd === "" ? size - 1 : Number(rawEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

/** 디스크의 파일을 (부분) 응답으로 만든다. 파일이 없으면 404. */
export async function fileResponse(
  filePath: string,
  options: FileResponseOptions,
): Promise<Response> {
  let size: number;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return new Response("찾을 수 없습니다.", { status: 404 });
    size = info.size;
  } catch {
    return new Response("찾을 수 없습니다.", { status: 404 });
  }

  const headers = new Headers({
    "Content-Type": options.contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=0, must-revalidate",
  });
  if (options.downloadName) {
    const encoded = encodeURIComponent(options.downloadName);
    headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encoded}`);
  }

  const range = options.range ? parseRange(options.range, size) : null;

  if (options.range && !range) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }

  if (range) {
    const length = range.end - range.start + 1;
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
    headers.set("Content-Length", String(length));
    const stream = createReadStream(filePath, { start: range.start, end: range.end });
    return new Response(Readable.toWeb(stream) as ReadableStream, { status: 206, headers });
  }

  headers.set("Content-Length", String(size));
  const stream = createReadStream(filePath);
  return new Response(Readable.toWeb(stream) as ReadableStream, { status: 200, headers });
}

/** 오류 응답을 한 가지 모양으로 통일한다. */
export function errorResponse(message: string, status = 400, hint?: string): Response {
  return Response.json({ error: message, hint }, { status });
}
