import { test, expect } from "@playwright/test";
test("presentation follows the stored revisions without creating a game", async ({
  page,
  context,
}) => {
  const calls = [];
  context.on("request", (r) => {
    if (r.url().includes("/api/")) calls.push(r.url());
  });
  await page.goto("/");
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: /How it works/ }).click();
  const guide = await opened;
  await expect(guide.locator("#step")).toHaveText("01 / 11");
  await guide.locator("#auto").click();
  await expect(guide.locator("#auto")).toHaveText("Pause");
  await guide.locator("#auto").click();
  await guide.keyboard.press("ArrowRight");
  await expect(guide.locator(".board div")).toHaveCount(128);
  await guide.locator("#next").click();
  await expect(guide.locator(".target")).toHaveCount(2);
  await guide.getByRole("button", { name: /Step 8 / }).click();
  await expect(guide.locator("#black .summary")).toContainText("Rev 3");
  await expect(guide.locator("#white .summary")).toContainText("Rev 4");
  await guide.screenshot({
    path: test.info().outputPath("offline.png"),
    fullPage: true,
  });
  await guide.locator("summary").click();
  const read = async (key) =>
    JSON.parse(await guide.locator("#" + key + "data").textContent());
  expect((await read("w")).fen).not.toEqual((await read("b")).fen);
  await guide.locator("#next").click();
  expect((await read("w")).fen).toEqual((await read("b")).fen);
  expect((await read("b")).legal).toContain("d8h4");
  await guide.setViewportSize({ width: 375, height: 812 });
  await guide.locator("summary").click();
  await guide.screenshot({
    path: test.info().outputPath("mobile.png"),
    fullPage: true,
  });
  await guide.locator("#next").click();
  expect((await read("db")).length).toBe(5);
  await guide.locator("#next").click();
  await expect(guide.locator("#phase")).toHaveText("Black wins");
  expect((await read("b")).legal).toEqual([]);
  expect(
    await guide.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await guide.locator("#next").click();
  await expect(guide.locator("#step")).toHaveText("01 / 11");
  expect(calls).toEqual([]);
});
