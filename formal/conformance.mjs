// Consume only the string/integer tuples printed by ChessCases.tla.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advance, start, snapshot } from "../src/game.js";

const lines = readFileSync(process.argv[2], "utf8").trim().split(/\r?\n/);
const cases = new Set();
const sources = new Set();
function command(move, expectedRevision) {
  if (move === "join" || move === "wrongInvite")
    return {
      type: "join",
      invite: move === "join" ? "valid" : "wrong",
      claim: "claim",
    };
  return move === "resign"
    ? { type: "resign", expectedRevision }
    : { type: "move", expectedRevision, uci: move };
}
function observe(g) {
  const w = snapshot(g, "white");
  const b = snapshot(g, "black");
  assert.equal(w.fen, b.fen);
  for (const view of [w, b]) {
    if (view.turn !== view.you) assert.deepEqual(view.legal, []);
    else assert.ok(view.legal.length > 0);
  }
  return [
    g.events.slice(1).map((e) => [e.seat, e.uci ?? e.type]),
    w.revision,
    w.phase,
    w.turn ?? "none",
    w.result?.winner ?? "none",
    g.events.filter((e) => e.uci).map((e) => e.uci),
  ];
}
for (const line of lines) {
  const [log, seat, move, r, expected] = JSON.parse(
    line.replaceAll("<<", "[").replaceAll(">>", "]"),
  );
  sources.add(JSON.stringify(log));
  cases.add(JSON.stringify([log, seat, move, r]));
  let g = start("example", "owner", "valid", 0);
  for (const [who, m] of log) {
    g = advance(g, who, command(m, g.events.length - 1), 1);
    assert.notEqual(typeof g, "string", line);
  }
  const before = structuredClone(g);
  const next = advance(g, seat, command(move, r), 2);
  assert.deepEqual(g, before, line);
  const changed = expected[1] !== log.length;
  const retry = move === "join" && log.length > 0;
  assert.equal(typeof next === "string", !changed && !retry, line);
  if (retry) assert.deepEqual(next, before, line);
  assert.deepEqual(
    observe(typeof next === "string" ? g : next),
    expected,
    line,
  );
}
assert.equal(sources.size, 26);
assert.equal(cases.size, 888);
console.log(
  `Matched ${cases.size} reducer cases across ${sources.size} source states.`,
);
