# 모자이크는 프레임 루프가 아니라 filtergraph로 만든다

## 맥락

영역에 모자이크를 씌우는 방법은 크게 둘이다.

1. 프레임을 하나씩 디코드해서 코드로 픽셀을 만지고 다시 인코드
2. ffmpeg filtergraph로 표현해 ffmpeg 안에서 끝내기

## 결정

filtergraph를 쓴다. 영역 하나당 이렇게 만든다.

```
[src]crop=W:H:x(t):y(t),scale=W/b:H/b:neighbor,scale=W:H:neighbor[mask]
[base][mask]overlay=x=x(t):y=y(t):enable='between(t,start,end)'
```

`x(t)`·`y(t)`는 추적점을 중첩 `if()`로 펼친 선형 보간식이다. `crop`과 `overlay`가 **같은 식**을
쓰기 때문에 잘라낸 자리에 정확히 다시 얹힌다.

## 이유

- 프레임 버퍼를 프로세스 경계 너머로 나르지 않는다. 1080p 30fps raw는 초당 90MB가 넘는다.
- ffmpeg의 스케일러는 SIMD로 최적화되어 있다. 직접 짠 루프보다 빠르다.
- 인코딩 파라미터, 픽셀 포맷, 타임스탬프 처리를 ffmpeg에 맡길 수 있다.

## 대가

**영역 크기가 재생 내내 고정된다.** `crop`은 프레임마다 다른 출력 크기를 낼 수 없다.
대상이 카메라 쪽으로 다가와 커지면 넉넉히 잡거나 구간을 나눠 영역을 두 개 만들어야 한다.

타원 모양도 포기했다. 알파 마스크를 만들어 합성해야 해서 그래프가 훨씬 복잡해지는데,
얻는 것은 모서리 모양뿐이다.

## 확인 방법

문자열만 봐서는 이스케이프가 맞는지, 파라미터가 유효 범위인지 알 수 없다.
`lib/video/pipeline.integration.test.ts`가 만들어낸 그래프를 실제 ffmpeg에 태워본다.
