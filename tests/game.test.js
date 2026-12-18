import test from "node:test";
import assert from "node:assert/strict";
import { advance, start, snapshot, replay, week } from "../src/game.js";
const waiting = start("game", "w", "i", 0);
const join = { type: "join", invite: "i", claim: "b" };
const active = advance(waiting, "black", join, 1);
const move = (g, uci, t = 2) =>
  advance(
    g,
    snapshot(g, "white").turn,
    { type: "move", expectedRevision: g.events.length - 1, uci },
    t,
  );
const play = (line) => line.split(" ").reduce((g, m) => move(g, m), active);
test("single-use invitation, retry and expiry", () => {
  assert.equal(
    advance(waiting, "black", { ...join, invite: "x" }, 1),
    "INVALID_INVITE",
  );
  assert.equal(advance(active, "black", join, 2), active);
  assert.equal(
    advance(active, "black", { ...join, claim: "c" }, 2),
    "GAME_FULL",
  );
  for (const g of [waiting, active, play("f2f3 e7e5 g2g4 d8h4")])
    assert.equal(advance(g, "black", join, g.expiresAt), "GAME_UNAVAILABLE");
  assert.equal(move(active, "e2e4", 86400001).expiresAt, week + 86400001);
});
test("per-seat legal moves and stale commands", () => {
  assert.equal(snapshot(active, "white").legal.length, 20);
  assert.deepEqual(snapshot(active, "black").legal, []);
  assert.equal(move(active, "e2e5"), "ILLEGAL_MOVE");
  const m = { type: "move", uci: "e2e4", expectedRevision: 1 };
  assert.equal(advance(active, "black", m, 2), "NOT_YOUR_TURN");
  const next = move(active, "e2e4");
  assert.equal(advance(next, "white", m, 3), "STALE_REVISION");
  assert.equal(snapshot(next, "black").legal.length, 20);
  assert.equal(active.events.length, 2);
});
test("replay preserves threefold repetition", () => {
  const g = play("g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8");
  assert.equal(g.result.reason, "threefold");
  assert.ok(replay(JSON.parse(JSON.stringify(g))).isThreefoldRepetition());
});
test("mate and resignation lock both seats", () => {
  const mate = play("f2f3 e7e5 g2g4 d8h4");
  assert.deepEqual(mate.result, { winner: "black", reason: "checkmate" });
  for (const seat of ["white", "black"]) {
    const m = { type: "resign", expectedRevision: 1 };
    const done = advance(active, seat, m, 3);
    assert.notEqual(done.result.winner, seat);
    assert.equal(advance(done, seat, m, 4), "GAME_INACTIVE");
    assert.equal(snapshot(mate, seat).revision, 5);
    assert.deepEqual(snapshot(mate, seat).legal, []);
  }
});
test("castling and en passant", () => {
  assert.equal(
    replay(play("e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1")).get("f1").type,
    "r",
  );
  assert.equal(replay(play("e2e4 a7a6 e4e5 d7d5 e5d6")).get("d5"), undefined);
});
test("promotion requires a choice", () => {
  const g = play("a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2");
  assert.equal(move(g, "b7a8"), "ILLEGAL_MOVE");
  for (const p of "qrbn")
    assert.equal(replay(move(g, "b7a8" + p)).get("a8").type, p);
});

test("replay frames expose only public fields and preserve a completed game", async () => {
  const { replayFrames } = await import("../src/game.js");
  const game = play("f2f3 e7e5 g2g4 d8h4");
  game.white = "white-private";
  game.black = "black-private";
  game.invite = "invite-private";
  game.events[1].claim = "claim-private";
  const before = structuredClone(game);
  const frames = replayFrames(game);
  assert.deepEqual(game, before);
  assert.ok(!JSON.stringify(frames).includes("-private"));
  assert.equal(frames[0].black, null);
  assert.equal(frames[1].white.legal.length, 20);
  assert.equal(frames[1].black.legal.length, 0);
  assert.equal(frames[5].black.result.winner, "black");
  assert.equal(frames[5].white.fen, snapshot(game, "white").fen);
  assert.equal(frames[5].white.expiresAt, undefined);
});
