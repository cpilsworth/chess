import { test, expect } from "@playwright/test";
const square = (p, s) => p.locator('[data-square="' + s + '"]');
async function move(p, uci) {
  await square(p, uci.slice(0, 2)).click();
  await square(p, uci.slice(2)).click();
  await expect(p.locator("#meta")).toContainText(uci);
}
test("invite, restricted moves, offline catchup, checkmate", async ({
  page: w,
  browser,
}) => {
  const b = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  w.on("pageerror", (e) => console.error(e.message));
  await w.goto("/");
  await w.locator("#create").click();
  await expect(w.locator("#invite")).toBeVisible();
  const link = await w.locator("input").inputValue();
  await b.goto(link);
  await expect(w.locator(".square:enabled")).toHaveCount(0);
  await b.locator("#join").tap();
  await expect(w.locator("h1")).toHaveText("Your turn");
  await expect(b.locator(".square").nth(56)).toHaveAttribute(
    "data-square",
    "h8",
  );
  await expect(b.locator(".square:enabled")).toHaveCount(0);
  await w.screenshot({ path: test.info().outputPath("board.png") });
  await b.locator("summary").click();
  await b.locator("#toggle").click();
  await square(w, "f2").press("Enter");
  await expect(w.locator(".target")).toHaveCount(2);
  await square(w, "f3").press("Enter");
  await expect(w.locator("#meta")).toContainText("f2f3");
  await b.locator("#toggle").click();
  await expect(b.locator("h1")).toHaveText("Your turn");
  await b.locator("#sync").click();
  await move(b, "e7e5");
  await w.reload();
  await move(w, "g2g4");
  await move(b, "d8h4");
  for (const p of [w, b]) {
    await expect(p.locator("h1")).toHaveText("Black wins");
    await expect(p.locator(".square:enabled")).toHaveCount(0);
    await expect(p.locator("#info")).toContainText("Revision 5");
  }
  await b.close();
});

test("persistent seat after browser restart, lost join reply, third player and resignation", async ({
  page: w,
  browser,
  playwright,
  baseURL,
}, info) => {
  const dir = info.outputPath("profile");
  const launch = () =>
    playwright.chromium.launchPersistentContext(dir, {
      executablePath: process.env.CHROMIUM_PATH,
      args: ["--disable-gpu", "--no-zygote"],
    });
  await w.goto("/");
  await w.locator("#create").click();
  await expect(w.locator("#invite")).toBeVisible();
  const link = await w.locator("input").inputValue();
  let ctx = await launch();
  try {
    let b = await ctx.newPage();
    await b.goto(link);
    await b.route(
      "**/join",
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await b.locator("#join").click();
    await expect(w.locator("h1")).toHaveText("Your turn");
    await expect(b.locator("#err")).toContainText("retry");
    await b.reload();
    await expect(b.locator("h1")).toHaveText("Waiting for White");
    await ctx.close();
    await move(w, "e2e4");
    ctx = await launch();
    b = await ctx.newPage();
    await b.goto(baseURL);
    await b.locator("#saved button").click();
    await expect(b.locator("h1")).toHaveText("Your turn");
    const visitor = await browser.newPage();
    await visitor.goto(link);
    await visitor.locator("#join").click();
    await expect(visitor.locator("h1")).toHaveText("Game full");
    await visitor.close();
    await b.locator("summary").click();
    await expect(b.locator("#history")).toContainText("e2e4");
    const secret = await b.evaluate(
      () =>
        JSON.parse(
          localStorage.getItem(
            Object.keys(localStorage).find((k) =>
              k.startsWith("correspondence:"),
            ),
          ),
        ).key,
    );
    expect((await b.locator("#log").textContent()).includes(secret)).toBe(
      false,
    );
    w.once("dialog", (d) => d.accept());
    await w.locator("#resign").click();
    await expect(b.locator("h1")).toHaveText("Black wins");
  } finally {
    await ctx.close();
  }
});

test("Worker gates, concurrent claims and WebSocket commands", async ({
  page,
  request,
  baseURL,
}) => {
  const path = "/api/games";
  expect(
    (
      await request.post(path, { headers: { Origin: "https://example.org" } })
    ).status(),
  ).toBe(403);
  await page.goto("/");
  const results = await page.evaluate(async () => {
    const post = (path, data) =>
      fetch("/api/games" + path, {
        method: "POST",
        body: JSON.stringify(data),
      });
    const { newKey, proof } = await import("/keys.js");
    const key = await newKey();
    const { gameId, invite } = await (await post("", { key })).json();
    const join = (claim) =>
      post("/" + gameId + "/join", { key: claim, invite });
    const claims = [await newKey(), await newKey()];
    const responses = await Promise.all(claims.map(join));
    const black = claims[responses.findIndex((r) => r.ok)];
    const socket = () =>
      new WebSocket(
        "ws://" + location.host + "/api/games/" + gameId + "/socket",
      );
    const one = (ws, type) =>
      new Promise((resolve) =>
        ws.addEventListener(type, resolve, { once: true }),
      );
    async function ask(ws, frame) {
      const reply = one(ws, "message");
      ws.send(JSON.stringify({ v: 1, ...frame }));
      return JSON.parse((await reply).data);
    }
    async function probe(frame) {
      const ws = socket();
      await one(ws, "open");
      const reply = await ask(ws, frame);
      ws.close();
      return reply.code;
    }
    const codes = [
      await probe({ type: "auth", token: "x".repeat(43) }),
      await probe({ v: 2, type: "auth" }),
      await probe({ type: "auth", token: "z".repeat(4100) }),
    ];
    const ws = socket(),
      bs = socket();
    await Promise.all([one(ws, "open"), one(bs, "open")]);
    async function login(socket, you, key) {
      const { nonce } = await ask(socket, { type: "hello" });
      const signed = await proof(gameId, { you, key }, nonce);
      if ((await ask(socket, signed)).type !== "state")
        throw Error("Login failed");
      return signed;
    }
    const signed = await login(ws, "white", key);
    await login(bs, "black", black);
    const duplicate = socket();
    await one(duplicate, "open");
    await ask(duplicate, { type: "hello" });
    if ((await ask(duplicate, signed)).code !== "AUTH_FAILED")
      throw Error("Replay accepted");
    const cmd = { type: "move", uci: "e2e4", expectedRevision: 1 };
    codes.push((await ask(bs, cmd)).code);
    const frames = [];
    ws.onmessage = (e) => frames.push(JSON.parse(e.data));
    for (const uci of ["e2e5", "e2e4", "d2d4"])
      ws.send(JSON.stringify({ v: 1, ...cmd, uci }));
    while (frames.length < 5) await one(ws, "message");
    ws.close();
    bs.close();
    return {
      statuses: responses.map((r) => r.status).sort(),
      codes,
      replies: frames.map((f) => f.code || f.revision),
    };
  });
  expect(results).toEqual({
    statuses: [200, 409],
    codes: [
      "AUTH_FAILED",
      "UNSUPPORTED_PROTOCOL",
      "INVALID_REQUEST",
      "NOT_YOUR_TURN",
    ],
    replies: ["ILLEGAL_MOVE", 1, 2, "STALE_REVISION", 2],
  });
});

test("expired or missing game stops reconnecting, unauthenticated sockets time out", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#create").click();
  await expect(page.locator("#invite")).toBeVisible();
  const reason = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const ws = new WebSocket(
          "ws://" +
            location.host +
            "/api/games/" +
            new URL(location.href).searchParams.get("game") +
            "/socket",
        );
        ws.onclose = (e) => resolve(e.reason);
      }),
  );
  expect(reason).toBe("AUTH_FAILED");
  const missing = "x".repeat(22);
  await page.evaluate(
    (id) =>
      localStorage.setItem(
        "correspondence:" + id,
        JSON.stringify({ token: "a".repeat(43), you: "white" }),
      ),
    missing,
  );
  await page.goto("/?game=" + missing);
  await expect(page.locator("h1")).toHaveText("Game unavailable");
  expect(
    await page.evaluate(
      (id) => localStorage.getItem("correspondence:" + id),
      missing,
    ),
  ).toBeNull();
});

test("all 64 squares stay equal as pieces enter empty ranks", async ({
  page: white,
  browser,
}) => {
  const black = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  await white.goto("/");
  await white.locator("#create").click();
  await expect(white.locator("#invite")).toBeVisible();
  await black.goto(await white.locator("input").inputValue());
  await black.locator("#join").click();
  await expect(white.locator("h1")).toHaveText("Your turn");
  await expect(black.locator("h1")).toHaveText("Waiting for White");

  async function checkGrid(page) {
    const board = await page.locator(".board").boundingBox();
    const side = board.width / 8;
    const sizes = await page.locator(".square").evaluateAll((cells) =>
      cells.map((cell) => {
        const { width, height } = cell.getBoundingClientRect();
        return [width, height];
      }),
    );
    expect(sizes).toHaveLength(64);
    // Fractional CSS pixel rounding can differ slightly between tracks.
    expect(
      Math.max(...sizes.flat().map((n) => Math.abs(n - side))),
    ).toBeLessThan(0.1);
  }
  for (const page of [white, black]) await checkGrid(page);
  for (const [player, uci] of [
    [white, "c2c4"],
    [black, "e7e5"],
    [white, "d2d3"],
  ]) {
    await move(player, uci);
    for (const page of [white, black]) {
      await expect(page.locator("#meta")).toContainText(uci);
      await checkGrid(page);
    }
  }
  await black.close();
});

test("private signing key cannot be exported and copying localStorage cannot resume White", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await page.locator("#create").click();
  await expect(page.locator("#invite")).toBeVisible();
  const record = await page.evaluate(async () => {
    const g = document.querySelector("chess-game");
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("correspondence-keys");
      r.onsuccess = () => resolve(r.result);
    });
    const key = await new Promise((resolve) => {
      const r = db.transaction("seats").objectStore("seats").get(g.record.key);
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    let blocked = false;
    try {
      await crypto.subtle.exportKey("pkcs8", key);
    } catch {
      blocked = true;
    }
    return {
      id: g.gameId,
      metadata: g.record,
      extractable: key.extractable,
      blocked,
    };
  });
  expect(record.extractable).toBe(false);
  expect(record.blocked).toBe(true);
  expect(record.metadata.token).toBeUndefined();
  const copy = await browser.newPage();
  await copy.goto(new URL("/", page.url()).href);
  await copy.evaluate(
    ({ id, metadata }) =>
      localStorage.setItem("correspondence:" + id, JSON.stringify(metadata)),
    record,
  );
  await copy.goto(page.url());
  await expect(copy.locator("h1")).toHaveText("Cannot resume");
  await copy.close();
});
