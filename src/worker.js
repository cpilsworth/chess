import { validKey, verify } from "./keys.js";
import { Diagnostics, commandFields } from "./diagnostics.js";
import { DurableObject } from "cloudflare:workers";
import { advance, start, snapshot, replay, replayFrames } from "./game.js";
const encode = new TextEncoder();
const idPattern = /^[\w-]{22}$/;
const valid = (x) => typeof x === "string" && /^[\w-]{43}$/.test(x);
const random = (n) =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const hash = async (value) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", encode.encode(value))),
  ).join(".");
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
function fail(code, status = 400) {
  return json(
    { code, message: code.toLowerCase().replaceAll("_", " ") },
    status,
  );
}
async function body(req) {
  if (!req.body) return {};
  const reader = req.body.getReader();
  let bytes = 0,
    text = "";
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((bytes += value.length) > 4096) {
      reader.cancel();
      throw Error();
    }
    text += decoder.decode(value, { stream: true });
  }
  return bytes ? JSON.parse(text + decoder.decode()) : {};
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.headers.get("Origin") !== url.origin)
      return fail("INVALID_ORIGIN", 403);
    const match = url.pathname.match(
      /^\/api\/games(?:\/([\w-]{22})\/(join|socket|replay|diagnostics))?$/,
    );
    if (!match) return fail("INVALID_REQUEST");
    const [, id, action] = match;
    const game = (key) => env.GAMES.get(env.GAMES.idFromName(key));
    try {
      if (action === "socket") {
        if (
          req.method !== "GET" ||
          req.headers.get("Upgrade")?.toLowerCase() !== "websocket"
        )
          return fail("INVALID_REQUEST");
        return await game(id).fetch(req);
      }
      if (req.method !== "POST") return fail("INVALID_REQUEST");
      if (
        !(
          await env.LIMIT.limit({
            key: req.headers.get("CF-Connecting-IP") || "local",
          })
        ).success
      )
        return fail("RATE_LIMITED", 429);
      let data;
      try {
        data = await body(req);
      } catch {
        return fail("INVALID_REQUEST");
      }
      if (action === "diagnostics") return fail("AUTH_FAILED", 403);
      if (action === "replay") {
        const frames = await game(id).publicReplay();
        return frames ? json({ frames }) : fail("GAME_UNAVAILABLE", 404);
      }
      if (!(await validKey(data?.key))) return fail("INVALID_REQUEST");
      if (!action) {
        for (let i = 0; i < 3; i++) {
          const gameId = random(16),
            invite = random(32);
          if (await game(gameId).create(gameId, data.key, await hash(invite)))
            return json({ gameId, invite }, 201);
        }
        return fail("TEMPORARY_FAILURE", 503);
      }
      if (!valid(data?.invite)) return fail("INVALID_REQUEST");
      const code = await game(id).join(
        await hash(data.invite),
        data.key,
        valid(data.legacy) ? await hash(data.legacy) : null,
      );
      return code
        ? fail(
            code,
            code === "GAME_FULL" ? 409 : code === "INVALID_INVITE" ? 403 : 404,
          )
        : json({ ok: true });
    } catch {
      return fail("TEMPORARY_FAILURE", 503);
    }
  },
};
const send = (ws, m) => ws.send(JSON.stringify({ v: 1, ...m }));
function close(ws, code) {
  try {
    send(ws, { type: "error", code });
    ws.close(4001, code);
  } catch {}
}
export class Game extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.challenges = new WeakMap();
    this.trace = new Diagnostics(ctx.storage.sql);
    this.peers = this.trace.peers;
    this.store = ctx.storage;
    this.store.sql.exec(
      "CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY, data TEXT)",
    );
  }
  read() {
    const row = this.store.sql
      .exec("SELECT data FROM game WHERE id=1")
      .toArray()[0];
    return row && JSON.parse(row.data);
  }
  live() {
    const g = this.read();
    return g && g.expiresAt > Date.now() ? g : null;
  }
  publicReplay() {
    const g = this.live();
    return g ? replayFrames(g) : null;
  }
  async save(g, peer) {
    // Called under the object input gate. Hold broadcasts until durable commit.
    await this.store.transaction(async (tx) => {
      await tx.setAlarm(g.expiresAt);
      this.store.sql.exec(
        "INSERT OR REPLACE INTO game VALUES(1,?)",
        JSON.stringify(g),
      );
      const last = g.events.at(-1);
      this.trace.record(g, "commit", last.seat ?? "white", peer, {
        event: last.type,
        uci: last.uci,
      });
    });
    this.broadcast(g);
  }
  create(id, white, invite) {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (this.read() || !idPattern.test(id)) return false;
      await this.save(start(id, white, invite));
      return true;
    });
  }
  join(invite, claim, legacy) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const g = this.live();
      if (legacy && g?.black === legacy && g.invite === invite) return null;
      const next = advance(g, "black", { type: "join", invite, claim });
      if (typeof next === "string") return next;
      if (next !== g) await this.save(next);
      return null;
    });
  }
  async alarm() {
    const g = this.read();
    if (!g) return;
    if (g.expiresAt > Date.now()) return this.store.setAlarm(g.expiresAt);
    for (const ws of this.peers.keys()) close(ws, "GAME_UNAVAILABLE");
    await this.store.deleteAll();
  }
  deliver(ws, g, reason, c) {
    const peer = this.peers.get(ws);
    const frame = snapshot(g, peer.seat, c);
    const delivery = this.trace.record(g, "send", peer.seat, peer, { reason });
    send(ws, { ...frame, delivery });
    peer.pending.set(delivery, frame.revision);
    if (peer.pending.size > 32)
      peer.pending.delete(peer.pending.keys().next().value);
  }
  broadcast(g) {
    const c = replay(g);
    for (const ws of this.peers.keys()) {
      try {
        this.deliver(ws, g, "broadcast", c);
      } catch {
        this.trace.disconnect(ws, g);
      }
    }
  }
  fetch() {
    // Upgrade even for an expired ID so browsers can read GAME_UNAVAILABLE.
    const [client, ws] = Object.values(new WebSocketPair());
    ws.accept();
    const timer = setTimeout(() => {
      if (!this.peers.has(ws)) close(ws, "AUTH_FAILED");
    }, 5000);
    const cleanup = () => {
      clearTimeout(timer);
      if (this.peers.has(ws)) this.trace.disconnect(ws, this.live());
    };
    ws.addEventListener("close", cleanup);
    ws.addEventListener("error", cleanup);
    ws.addEventListener("message", ({ data }) => {
      this.ctx.blockConcurrencyWhile(async () => {
        try {
          await this.message(ws, data);
        } catch {
          close(ws, "TEMPORARY_FAILURE");
        }
      });
    });
    return new Response(null, { status: 101, webSocket: client });
  }
  async message(ws, data) {
    if (ws.readyState !== 1) return;
    if (typeof data !== "string" || encode.encode(data).length > 4096)
      return close(ws, "INVALID_REQUEST");
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return close(ws, "INVALID_REQUEST");
    }
    if (m?.v !== 1) return close(ws, "UNSUPPORTED_PROTOCOL");
    const g = this.live();
    if (!g) return close(ws, "GAME_UNAVAILABLE");
    const peer = this.peers.get(ws);
    const seat = peer?.seat;
    if (!seat) {
      if (m.type === "hello" && !this.challenges.has(ws)) {
        const nonce = random(32);
        this.challenges.set(ws, nonce);
        return send(ws, { type: "challenge", nonce });
      }
      const nonce = this.challenges.get(ws);
      this.challenges.delete(ws);
      if (
        m.type !== "auth" ||
        !(await verify(g.id, m, nonce)) ||
        ws.readyState !== 1
      )
        return close(ws, "AUTH_FAILED");
      const role = m.seat;
      if (g[role] !== m.key) {
        // Existing seats can migrate once. Retry after a lost reply uses the bound key.
        if (
          m.purpose !== "play" ||
          !valid(m.legacy) ||
          g[role] !== (await hash(m.legacy))
        )
          return close(ws, "AUTH_FAILED");
        g[role] = m.key;
        this.store.sql.exec(
          "UPDATE game SET data=? WHERE id=1",
          JSON.stringify(g),
        );
      }
      if (m.purpose === "diagnostics") {
        send(ws, {
          type: "diagnostics",
          frames: replayFrames(g),
          timeline: this.trace.list(),
        });
        return ws.close(1000, "complete");
      }
      this.trace.connect(ws, role, g);
      return this.deliver(ws, g, "auth");
    }
    if (m.type === "ping") return send(ws, { type: "pong" });
    if (m.type === "ack") return this.trace.acknowledge(ws, g, m);
    if (m.type === "sync") {
      this.trace.record(g, "sync", seat, peer);
      return this.deliver(ws, g, "sync");
    }
    if (
      m.type === "history" &&
      Number.isInteger(m.afterRevision) &&
      m.afterRevision >= -1 &&
      m.afterRevision < g.events.length
    ) {
      const from = m.afterRevision + 1;
      return send(ws, {
        type: "events",
        events: g.events.slice(from, from + 50),
        hasMore: g.events.length > from + 50,
      });
    }
    const fields = commandFields(m);
    this.trace.record(g, "request", seat, peer, fields);
    const next =
      ["move", "resign"].includes(m.type) &&
      Number.isSafeInteger(m.expectedRevision)
        ? advance(g, seat, m)
        : "INVALID_REQUEST";
    if (typeof next === "string") {
      this.trace.record(g, "reject", seat, peer, { ...fields, code: next });
      send(ws, { type: "error", code: next, revision: g.events.length - 1 });
      return this.deliver(ws, g, "correction");
    }
    await this.save(next, peer);
  }
}
