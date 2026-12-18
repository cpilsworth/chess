import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { start } from "../src/game.js";
// Load the actual socket handler with a minimal stand-in for the Worker base class.
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (name === "cloudflare:workers")
      return {
        url: "data:text/javascript,export class DurableObject {}",
        shortCircuit: true,
      };
    return next(name, ctx);
  },
});
const { Game } = await import("../src/worker.js");
hooks.deregister();
test("legacy seat migration is single-use, bound to the game and purpose, and preserves the game", async () => {
  const legacy = "L".repeat(43);
  const encode = new TextEncoder();
  const digest = Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", encode.encode(legacy)),
    ),
  ).join(".");
  let game = start("example", digest, "invite");
  const original = structuredClone(game);
  const handler = Object.create(Game.prototype);
  Object.assign(handler, {
    peers: new Map(),
    challenges: new WeakMap(),
    live: () => structuredClone(game),
    trace: { connect() {} },
    deliver: () => true,
    store: { sql: { exec: (_, data) => (game = JSON.parse(data)) } },
  });
  async function login({
    id = "example",
    purpose = "play",
    token = legacy,
  } = {}) {
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign", "verify"],
    );
    const key = Buffer.from(
      await crypto.subtle.exportKey("raw", pair.publicKey),
    ).toString("base64");
    let msg;
    const ws = {
      readyState: 1,
      send: (s) => (msg = JSON.parse(s)),
      close() {},
    };
    await handler.message(ws, JSON.stringify({ v: 1, type: "hello" }));
    const bytes = encode.encode(
      JSON.stringify(["chess-v1", id, "white", purpose, msg.nonce]),
    );
    const signature = Buffer.from(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        pair.privateKey,
        bytes,
      ),
    ).toString("base64");
    return handler.message(
      ws,
      JSON.stringify({
        v: 1,
        type: "auth",
        seat: "white",
        key,
        signature,
        purpose,
        legacy: token,
      }),
    );
  }
  assert.equal(await login({ id: "other" }), undefined);
  assert.equal(await login({ purpose: "diagnostics" }), undefined);
  assert.equal(await login({ token: "x".repeat(43) }), undefined);
  assert.deepEqual(game, original);
  assert.equal(await login(), true);
  assert.notEqual(game.white, digest);
  assert.deepEqual({ ...game, white: digest }, original);
  const bound = game.white;
  assert.equal(await login(), undefined);
  assert.equal(game.white, bound);
});
