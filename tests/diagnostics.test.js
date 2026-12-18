import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Diagnostics, commandFields } from "../src/diagnostics.js";

test("diagnostic rows survive restart and pruning without retaining raw messages", () => {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query, ...args) {
      const rows = db.prepare(query).all(...args);
      return { toArray: () => rows, one: () => rows[0] };
    },
  };
  const game = { events: [{}, {}], expiresAt: Date.now() + 86400000 };
  const d = new Diagnostics(sql);
  const ws = {};
  d.connect(ws, "white", game);
  const p = d.peers.get(ws);
  p.pending.set(2, 1);
  d.acknowledge(ws, game, { delivery: 2, revision: 9 });
  d.acknowledge(ws, game, { delivery: 999, revision: 1 });
  assert.equal(d.list().length, 1);
  d.acknowledge(ws, game, { delivery: 2, revision: 1 });
  d.acknowledge(ws, game, { delivery: 2, revision: 1 });
  assert.equal(d.list().length, 2);
  for (let i = 0; i < 1001; i++) d.record(game, "sync", "white", p);
  const fresh = new Diagnostics(sql);
  const rows = fresh.list();
  assert.equal(rows.length, 1000);
  assert.equal(rows[0].seq, 4);
  assert.equal(rows[0].seen.white, 1);
  assert.equal(fresh.peers.size, 0);
  assert.equal(fresh.seen.white, 1);
  assert.equal(
    fresh.record({ ...game, expiresAt: 0 }, "sync", "white", p),
    undefined,
  );
  assert.equal(fresh.record(game, "sync", "white", p), 1004);
  assert.equal(
    JSON.stringify(
      commandFields({
        type: "move",
        uci: "private",
        token: "private",
        expectedRevision: "private",
      }),
    ),
    '{"command":"move"}',
  );
  db.close();
});
