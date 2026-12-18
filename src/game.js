import { Chess } from "chess.js";
export const week = 7 * 86400000;
export const other = (seat) => (seat === "white" ? "black" : "white");
const turn = (c) => (c.turn() === "w" ? "white" : "black");
export function start(id, white, invite, now = Date.now()) {
  return {
    id,
    white,
    invite,
    black: null,
    phase: "waiting",
    result: null,
    expiresAt: now + week,
    events: [{ revision: 0, type: "create" }],
  };
}
export function replay(g) {
  const c = new Chess();
  for (const event of g.events) if (event.uci) c.move(event.uci);
  return c;
}
function result(c, seat) {
  if (c.isCheckmate()) return { winner: seat, reason: "checkmate" };
  const reason = c.isStalemate()
    ? "stalemate"
    : c.isInsufficientMaterial()
      ? "insufficient_material"
      : c.isThreefoldRepetition()
        ? "threefold"
        : c.isDrawByFiftyMoves()
          ? "fifty_move"
          : null;
  return reason ? { winner: null, reason } : null;
}
export function snapshot(g, seat, c = replay(g)) {
  const active = g.phase === "active";
  return {
    type: "state",
    v: 1,
    gameId: g.id,
    revision: g.events.length - 1,
    phase: g.phase,
    you: seat,
    turn: active ? turn(c) : null,
    fen: c.fen(),
    legal:
      active && seat === turn(c)
        ? c.moves({ verbose: true }).map((m) => m.lan)
        : [],
    inCheck: c.inCheck(),
    lastMove: g.events.findLast((e) => e.uci)?.uci ?? null,
    result: g.result,
    expiresAt: new Date(g.expiresAt).toISOString(),
  };
}
// Never mutate the committed state. An exact join retry returns the same object.
export function advance(g, seat, m, now = Date.now()) {
  if (!g || now >= g.expiresAt) return "GAME_UNAVAILABLE";
  const revision = g.events.length;
  const next = { ...g, expiresAt: now + week };
  const event = { type: m.type, revision, seat };
  if (m.type === "join") {
    if (g.invite !== m.invite) return "INVALID_INVITE";
    if (g.black) return g.black === m.claim ? g : "GAME_FULL";
    next.black = m.claim;
    next.phase = "active";
  } else {
    if (g.phase !== "active") return "GAME_INACTIVE";
    if (m.expectedRevision !== revision - 1) return "STALE_REVISION";
    if (m.type === "resign")
      next.result = { winner: other(seat), reason: "resignation" };
    else if (m.type === "move") {
      const c = replay(g);
      if (turn(c) !== seat) return "NOT_YOUR_TURN";
      if (!c.moves({ verbose: true }).some((x) => x.lan === m.uci))
        return "ILLEGAL_MOVE";
      c.move(m.uci);
      event.uci = m.uci;
      next.result = result(c, seat);
    } else return "INVALID_REQUEST";
  }
  if (next.result) {
    next.phase = "finished";
    event.result = next.result;
  }
  next.events = [...g.events, event];
  return next;
}

// Replay only public events, once in order. Historical expiry times were
// never recorded, so do not present the current deadline as a past value.
export function replayFrames(game) {
  const chess = new Chess();
  const events = [];
  const frames = [];
  for (const { revision, type, seat, uci, result } of game.events) {
    if (uci) chess.move(uci);
    const outcome = result
      ? { winner: result.winner, reason: result.reason }
      : null;
    const event = { revision, type, seat, uci };
    if (outcome) event.result = outcome;
    events.push(event);
    const position = {
      id: game.id,
      events,
      phase: outcome ? "finished" : revision === 0 ? "waiting" : "active",
      result: outcome,
      expiresAt: game.expiresAt,
    };
    const view = (player) => {
      const { expiresAt, ...state } = snapshot(position, player, chess);
      return state;
    };
    frames.push({
      event,
      white: view("white"),
      black: revision === 0 ? null : view("black"),
    });
  }
  return frames;
}
