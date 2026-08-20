import { expect, test } from "@playwright/test";

test("첫 화면은 업로드를 안내한다", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("영상 익명화 스튜디오");
  await expect(page.getByRole("heading", { name: "영상을 올려주세요" })).toBeVisible();
  await expect(page.getByRole("button", { name: "영상 선택" })).toBeVisible();
});
