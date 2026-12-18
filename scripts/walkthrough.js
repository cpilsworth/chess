// Generate public example frames via the same reducers the Worker uses.
// Never copy the game's private credential fields into the static assets.
import { start, advance, snapshot } from "../src/game.js";
import { writeFileSync } from "node:fs";
const now = Date.UTC(2026, 11, 18, 12);
let game = start("example", "white-hash", "invite-hash", now);
const frames = [];
function capture() {
  frames.push({
    events: game.events,
    white: snapshot(game, "white"),
    black: game.black ? snapshot(game, "black") : null,
  });
}
capture();
game = advance(
  game,
  "black",
  { type: "join", invite: game.invite, claim: "black-hash" },
  now + 60000,
);
capture();
for (const uci of ["f2f3", "e7e5", "g2g4", "d8h4"]) {
  const { turn, revision } = snapshot(game, "white");
  game = advance(
    game,
    turn,
    { type: "move", expectedRevision: revision, uci },
    now + frames.length * 60000,
  );
  capture();
}
writeFileSync(
  new URL("../public/example.json", import.meta.url),
  JSON.stringify(frames, null, 2) + "\n",
);
