# Checking the chess protocol with TLA+ and TLC

Can a rejected command change the authoritative history? Can a delayed message take a browser backwards? When must a reconnected player catch up? These models separate game decisions from delivery.

## Reproduce the checks

From the repository root, use Java 21, Node.js 24 and a POSIX shell. Install the project dependencies and the [TLA+ 1.7.4 release](https://github.com/tlaplus/tlaplus/releases/tag/v1.7.4) once.

```sh
npm ci
mkdir -p "$HOME/.cache"
curl -fL https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar \
  -o "$HOME/.cache/tla2tools-1.7.4.jar"
npm run verify:formal
```

Alternatively set `TLA_JAR` to the path of that release jar. The runner verifies its SHA-256 before executing it. It uses a temporary directory, one worker, a fixed fingerprint polynomial and a 512 MiB Java heap. It exits nonzero on a failed check, mismatch or missing expected counterexample. Use `SHOW_TRACES=1 npm run verify:formal` to print the deliberately failing traces. The normal models are unchanged.

## Read the models

| Module | State and actions | Properties |
| --- | --- | --- |
| [ChessFSM](ChessFSM.tla) | Start after creation. Pick any actor, candidate command and expected revision. Compute one atomic outcome. | Replay agrees with history, revision equals event count minus one, rejected actions preserve state, legal actions append exactly once, move lists respect turn. |
| [ChessProtocol](ChessProtocol.tla) | Interleave server actions with connection changes and receipt of historical snapshots by either browser. | No future snapshot, no rollback, append-only history, stable finished state, eventual catch-up under weak fairness. |
| [ChessCases](ChessCases.tla) | Export finite input and output tuples via TLC's user file. | [Conformance checks](conformance.mjs) reconstruct each source in the real reducer and compare the observable outcome. |

Each module has a matching .cfg file. Scope and run counts are in [VerificationResults.md](VerificationResults.md).

### Worked example

| Event | Durable revision | White sees | Black sees |
| --- | --- | --- | --- |
| Both have received the join | 1 | 1 | 1 |
| White plays f2f3 and gets the new snapshot | 2 | 2 | 1 |
| Black requests a move based on revision 1 | 2 | 2 | 1 |
| Black receives the corrective snapshot | 2 | 2 | 2 |
| A delayed revision 1 arrives at Black | 2 | 2 | 2 |

A row can combine several transitions. In the third row the stale request produces no new event. In the last row the client ignores the older revision. Removing that comparison causes TLC to find a rollback.

### What is abstracted

- **Chess.** The board is a sequence of UCI moves. The two lines are f2f3 e7e5 g2g4 d8h4 (mate) and e2e4 e7e5 g2g4 b8c6 (still active). Only the indicated next moves plus an illegal rook move a1a8 are submitted. At the four-ply horizon an active player may still resign. An empty set of modelled continuations does not imply stalemate. The JavaScript engine covers more moves and endings.
- **Commands.** Revisions range from zero through one beyond the current revision. Both seats may resign even out of turn. A guest models an unauthenticated request. A valid Black join has one abstract claimant, so repeating it preserves state. An invalid invitation cannot advance the game. The model collapses rejection and an idempotent join to the same unchanged state. Token generation, independent competing claimants and HTTP error codes are outside scope.
- **Storage.** A single match starts with a committed create event at revision zero. Durable Object serialisation and atomic durable commits are assumptions. The replay invariant checks the event prefix against the abstract board, turn and winner. It does not simulate SQLite faults, alarm scheduling, expiry or object restarts. The properties hold for one game lifetime before deletion.
- **Delivery.** Each seat has one abstract browser. The server may receive a command even after disconnect. The network can delay, drop, duplicate or reorder authentic snapshots by selecting any committed revision available to the seat. A revision uniquely names a prefix in this match. The model tracks revision numbers, not frame contents, token theft, multiple games or UI bugs. It deliberately allows more reorderings than a single WebSocket.
- **Liveness.** The finite histories eventually stop growing. For each seat, if it stays online from some point onward, weak fairness of Refresh requires a continuously enabled delivery that would advance its view to eventually happen. Under that assumption its view eventually matches the server and stays matched. There is no time bound. An indefinitely disconnected player or a permanently silent connection has no such guarantee. The JavaScript reconnect and heartbeat code is not itself proved fair.

### Mapping to the implementation

- [src/game.js](../src/game.js) implements start, advance, replay and snapshot. The reducer comparison checks accepted versus rejected commands, public event order, move sequence, revision, phase, turn, winner, seat visibility and input immutability. It checks agreement of the two FENs, not their chess correctness.
- [src/worker.js](../src/worker.js) authenticates before invoking the reducer, serialises commits and broadcasts after storage. Those are boundary assumptions. The guest case stays in TLC because the reducer takes an already authenticated seat.
- [public/chess-game.js](../public/chess-game.js) filters old snapshots and reconnects. [Browser tests](../tests/browser.spec.js) exercise the actual Worker and UI separately. The formal run does not execute browser or Worker code.
