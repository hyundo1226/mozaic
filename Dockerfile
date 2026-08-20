# 이 서비스는 ffmpeg, 한국어 글꼴, 파이썬(faster-whisper)에 기댄다.
# 셋 중 하나만 빠져도 기능이 조용히 사라지므로 이미지에 함께 담는다.
FROM oven/bun:1-debian AS base

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ffmpeg \
        fonts-noto-cjk \
        python3 \
        python3-pip \
    && rm -rf /var/lib/apt/lists/*

# faster-whisper는 자막용이다. 없어도 모자이크와 음성 변조는 동작한다.
RUN pip3 install --no-cache-dir --break-system-packages faster-whisper

WORKDIR /app

FROM base AS deps
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN bun run build

FROM base AS runner
ENV NODE_ENV=production
ENV MOZAIC_STORAGE_DIR=/data

COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY package.json ./
COPY scripts ./scripts

# 업로드 원본과 결과물은 컨테이너 밖에 두는 편이 좋다.
VOLUME ["/data"]
EXPOSE 3000

CMD ["bun", "run", "start"]
