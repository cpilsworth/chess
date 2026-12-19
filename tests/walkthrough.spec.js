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

test("replay a game by ID without a seat and return to the example", async ({
  page: w,
  browser,
}) => {
  const b = await browser.newPage(),
    guide = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await w.goto("/");
  await w.locator("#create").click();
  await expect(w.locator("#invite")).toBeVisible();
  const id = await w.locator("#game-id").textContent();
  expect(id).toHaveLength(22);
  await guide.goto(new URL("/how-it-works.html?game=" + id, w.url()).href);
  await expect(guide.locator("#step")).toHaveText("01 / 1");
  await expect(guide.locator("#auto")).toBeDisabled();
  await b.goto(await w.locator("input").inputValue());
  await b.locator("#join").click();
  for (const sq of ["e2", "e4"])
    await w.locator('[data-square="' + sq + '"]').click();
  await expect(b.locator("h1")).toHaveText("Your turn");
  b.once("dialog", (d) => d.accept());
  await b.locator("#resign").click();
  await expect(w.locator("h1")).toHaveText("White wins");
  await guide.getByText("Use example").click();
  // Wait for the example module to finish loading and install its form handler.
  await expect(guide.locator("#step")).toHaveText("01 / 11");
  await guide.locator("#game").fill("short");
  await guide.locator("#game").press("Enter");
  await expect(guide.locator("#problem")).toContainText("22-character");
  await guide.locator("#game").fill("x".repeat(22));
  await guide.locator("#game").press("Enter");
  await expect(guide.locator("#problem")).toContainText("expired");
  await guide.locator("#game").fill(id);
  await guide.locator("#game").press("Enter");
  await expect(guide.locator("#step")).toHaveText("01 / 4");
  await guide.locator("#timeline").press("End");
  await expect(guide.locator("#phase")).toHaveText("White wins");
  await expect(guide.locator("#history")).toContainText("black resigns");
  await guide.locator("#prev").click();
  await expect(guide.locator("#phase")).toHaveText("Black to move");
  await expect(guide.locator("#bdata")).toContainText("e2e4");
  expect(await guide.evaluate(() => localStorage.length)).toBe(0);
  expect(
    await guide.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await guide.screenshot({
    path: test.info().outputPath("replay.png"),
    fullPage: true,
  });
  await guide.locator("#game").fill("");
  await guide.locator("#game").press("Enter");
  await expect(guide.locator("#step")).toHaveText("01 / 11");
  await expect(w.locator("#info")).toContainText("Revision 3");
  await guide.close();
  await b.close();
});
