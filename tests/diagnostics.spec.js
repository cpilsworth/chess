import { test, expect } from "@playwright/test";
test("private time travel tracks rejected commands, offline views and resync without new revisions", async ({
  page: w,
  browser,
}, info) => {
  const b = await browser.newPage();
  await w.goto("/");
  await w.locator("#create").click();
  await expect(w.locator("#invite")).toBeVisible();
  const link = await w.locator("input").inputValue();
  await b.goto(link);
  await b.locator("#join").click();
  await expect(w.locator("h1")).toHaveText("Your turn");
  await expect(b.locator("h1")).toHaveText("Waiting for White");
  const read = () =>
    w.evaluate(async () => {
      const game = document.querySelector("chess-game");
      return (
        await fetch("/api/games/" + game.gameId + "/diagnostics", {
          method: "POST",
          body: JSON.stringify({ token: game.record.token }),
        })
      ).json();
    });
  await expect
    .poll(async () => (await read()).timeline.at(-1).seen.black)
    .toBe(1);
  await b.locator("summary").click();
  await b.locator("#toggle").click();
  await expect
    .poll(async () => (await read()).timeline.at(-1).online.black)
    .toBe(0);
  await w.evaluate(() =>
    document.querySelector("chess-game").send({
      type: "move",
      uci: "e2e5",
      expectedRevision: 1,
      extra: "never-log-this",
    }),
  );
  await expect(w.locator("#err")).toContainText("ILLEGAL MOVE");
  for (const sq of ["e2", "e4"])
    await w.locator('[data-square="' + sq + '"]').click();
  await expect
    .poll(async () => (await read()).timeline.at(-1).seen.white)
    .toBe(2);
  await b.locator("#toggle").click();
  await expect(b.locator("h1")).toHaveText("Your turn");
  await b.locator("#sync").click();
  await expect
    .poll(async () => (await read()).timeline.some((e) => e.type === "sync"))
    .toBe(true);
  await w.locator("summary").click();
  const opened = w.waitForEvent("popup");
  await w.locator("#debug").click();
  const debug = await opened;
  await expect(debug.locator("#records [data-type=reject]")).toHaveCount(1);
  await debug.locator("#filter").selectOption("reject");
  await debug.locator("#records [data-type=reject]").click();
  await expect(debug.locator("#delta")).toContainText("No change");
  await expect(debug.locator("#copy")).toContainText("ILLEGAL_MOVE");
  await expect(debug.locator("#revision")).toContainText("Revision 1");
  await debug.locator("#filter").selectOption("");
  const data = await read();
  const lag = data.timeline.find(
    (e) => e.seen.white === 2 && e.seen.black === 1 && !e.online.black,
  );
  await debug
    .locator("#records button")
    .nth(data.timeline.indexOf(lag))
    .click();
  await expect(debug.locator("#white .summary")).toContainText("Ack r2");
  await expect(debug.locator("#black .summary")).toContainText(
    "Ack r1 · Behind",
  );
  await expect(debug.locator("#black .seat span")).toHaveText("Offline");
  await debug.screenshot({
    path: info.outputPath("debug.png"),
    fullPage: true,
  });
  await debug.locator("#latest").click();
  await expect(debug.locator("#black .summary")).toContainText("Ack r2");
  await debug.setViewportSize({ width: 375, height: 812 });
  await debug.locator("summary").click();
  expect(
    await debug.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  const payload = JSON.stringify(data);
  expect(payload).not.toContain("never-log-this");
  expect(payload).not.toContain(link.split("#invite=")[1]);
  expect(
    data.timeline.filter((e) => e.type === "commit").map((e) => e.revision),
  ).toEqual([0, 1, 2]);
  for (const p of [w, b]) {
    const token = await p.evaluate(
      () => document.querySelector("chess-game").record.token,
    );
    expect(payload.includes(token)).toBe(false);
  }
  const visitor = await browser.newPage();
  await visitor.goto(debug.url());
  await expect(visitor.locator("#problem")).toContainText("valid player seat");
  expect(
    await visitor.evaluate(async () => {
      const api =
        "/api/games/" + new URL(location.href).searchParams.get("game");
      const response = await fetch(api + "/diagnostics", {
        method: "POST",
        body: JSON.stringify({ token: "a".repeat(43) }),
      });
      const replay = await (
        await fetch(api + "/replay", { method: "POST" })
      ).json();
      return [
        response.status,
        Object.keys(replay),
        JSON.stringify(replay).includes("ILLEGAL_MOVE"),
      ];
    }),
  ).toEqual([403, ["frames"], false]);
  await visitor.close();
  await b.close();
});
