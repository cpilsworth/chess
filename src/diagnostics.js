// No raw frames or credentials. Each row is independently readable after pruning.
const limit = 1000;
export class Diagnostics {
  constructor(sql) {
    this.sql = sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS diagnostics (seq INTEGER PRIMARY KEY AUTOINCREMENT, entry TEXT NOT NULL)",
    );
    const previous = sql
      .exec("SELECT entry FROM diagnostics ORDER BY seq DESC LIMIT 1")
      .toArray()[0];
    this.seen = previous
      ? JSON.parse(previous.entry).seen
      : { white: null, black: null };
    this.peers = new Map();
  }
  record(game, type, seat, peer, fields = {}) {
    if (!game || game.expiresAt <= Date.now()) return;
    const online = { white: 0, black: 0 };
    for (const client of this.peers.values()) online[client.seat]++;
    const entry = {
      time: new Date().toISOString(),
      type,
      revision: game.events.length - 1,
      seat,
      connection: peer?.id,
      online,
      seen: this.seen,
      ...fields,
    };
    const { seq } = this.sql
      .exec(
        "INSERT INTO diagnostics(entry) VALUES(?) RETURNING seq",
        JSON.stringify(entry),
      )
      .one();
    if (seq > limit)
      this.sql.exec("DELETE FROM diagnostics WHERE seq <= ?", seq - limit);
    return seq;
  }
  list() {
    return this.sql
      .exec("SELECT seq,entry FROM diagnostics ORDER BY seq")
      .toArray()
      .map(({ seq, entry }) => ({ seq, ...JSON.parse(entry) }));
  }
  connect(ws, seat, game) {
    const peer = {
      seat,
      id: crypto.randomUUID().slice(0, 8),
      pending: new Map(),
    };
    this.peers.set(ws, peer);
    this.record(game, "connect", seat, peer);
  }
  disconnect(ws, game) {
    const peer = this.peers.get(ws);
    if (!peer) return;
    this.peers.delete(ws);
    this.record(game, "disconnect", peer.seat, peer);
  }
  acknowledge(ws, g, m) {
    const peer = this.peers.get(ws);
    if (!peer.pending.has(m.delivery)) return;
    const received = peer.pending.get(m.delivery);
    if (received !== m.revision) return;
    peer.pending.delete(m.delivery);
    this.seen[peer.seat] = received;
    this.record(g, "ack", peer.seat, peer, { delivery: m.delivery, received });
  }
}
// Log only a recognised command, a bounded revision and syntactically valid UCI.
export function commandFields(m) {
  return {
    command: m.type === "move" || m.type === "resign" ? m.type : "unknown",
    expectedRevision: Number.isSafeInteger(m.expectedRevision)
      ? m.expectedRevision
      : undefined,
    uci:
      m.type === "move" &&
      typeof m.uci === "string" &&
      /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.uci)
        ? m.uci
        : undefined,
  };
}
