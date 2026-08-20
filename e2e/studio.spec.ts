import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * 업로드 → 영역 지정 → 처리 → 내려받기까지 한 바퀴.
 *
 * 픽스처가 WebM(VP9/Opus)인 이유는 Playwright가 받아오는 Chromium 빌드에 H.264 디코더가
 * 없기 때문이다. 서버 쪽 처리는 형식과 무관하게 ffmpeg가 맡는다.
 */
const FIXTURE = path.join(__dirname, "fixtures", "sample.webm");

async function uploadFixture(page: Page) {
  await page.goto("/");
  await page.locator("input[type=file]").setInputFiles(FIXTURE);
  await expect(page.getByRole("application")).toBeVisible({ timeout: 30_000 });
}

/** 편집 화면 위에서 사각형을 하나 끌어 만든다. */
async function drawRegion(page: Page, from = { x: 0.12, y: 0.15 }, to = { x: 0.4, y: 0.6 }) {
  const canvas = page.getByRole("application");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("편집 화면을 찾지 못했습니다.");

  await page.mouse.move(box.x + box.width * from.x, box.y + box.height * from.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to.x, box.y + box.height * to.y, { steps: 10 });
  await page.mouse.up();
}

test.describe("영상 익명화 스튜디오", () => {
  test("영상을 올리면 편집 화면과 영상 정보가 나온다", async ({ page }) => {
    await uploadFixture(page);
    await expect(page.getByText("영상 크기 320×180")).toBeVisible();
    await expect(page.getByText("아직 지정한 영역이 없습니다.", { exact: false })).toBeVisible();
  });

  test("드래그하면 영역이 만들어지고 목록에 보인다", async ({ page }) => {
    await uploadFixture(page);
    await drawRegion(page);

    await expect(page.getByRole("heading", { name: "모자이크 영역 1개" })).toBeVisible();
    await expect(page.getByRole("button", { name: "영역 1", exact: true })).toBeVisible();
    await expect(page.getByText("추적점 1개")).toBeVisible();
  });

  test("다른 시각에서 영역을 옮기면 추적점이 늘어난다", async ({ page }) => {
    await uploadFixture(page);
    await drawRegion(page);

    // 재생 위치를 옮긴 뒤 추적점을 찍는다.
    await page.getByRole("button", { name: "조금 앞으로" }).click();
    await page.getByRole("button", { name: "조금 앞으로" }).click();
    await page.getByRole("button", { name: "현재 위치 기록" }).click();

    await expect(page.getByText("추적점 2개")).toBeVisible();
  });

  test("영역을 지우면 목록이 비워진다", async ({ page }) => {
    await uploadFixture(page);
    await drawRegion(page);
    await page.getByRole("button", { name: "영역 1 삭제" }).click();

    await expect(page.getByRole("heading", { name: "모자이크 영역 0개" })).toBeVisible();
  });

  test("미리 뽑기를 누르면 결과 영상과 내려받기 링크가 나온다", async ({ page }) => {
    await uploadFixture(page);
    await drawRegion(page);

    // 이 환경에는 Whisper 모델이 없을 수 있으니 자막은 끄고 돌린다.
    await page.getByRole("tab", { name: "자막" }).click();
    await page.getByRole("switch", { name: "자동 자막 넣기" }).click();
    await expect(page.getByRole("switch", { name: "자동 자막 넣기" })).not.toBeChecked();

    await page.getByRole("button", { name: /미리 뽑기/ }).click();

    await expect(page.getByText("처리가 끝났습니다")).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole("link", { name: "영상 내려받기" })).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "영상 내려받기" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.mp4$/);
  });
});
