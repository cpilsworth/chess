import { newKey, proof, removeKey } from "./keys.js";
import { view } from "./view.js";
import { pieceSvg } from "./chess-pieces.js";
const prefix = "correspondence:";
const initial = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const names = {
  p: "pawn",
  b: "bishop",
  k: "king",
  r: "rook",
  n: "knight",
  q: "queen",
};
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const load = (id) => JSON.parse(localStorage.getItem(prefix + id));
const url = (id, invite) =>
  location.origin +
  location.pathname +
  "?game=" +
  id +
  (invite ? "#invite=" + invite : "");
class ChessGame extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.$ = (s) => this.shadowRoot.querySelector(s);
    this.logs = [];
    this.events = [];
    this.attempt = 0;
  }
  connectedCallback() {
    const $ = this.$;
    this.shadowRoot.innerHTML = view;
    this.api = this.getAttribute("api-base") || "/api/games";
    this.gameId = new URLSearchParams(location.search).get("game");
    this.invite = new URLSearchParams(location.hash.slice(1)).get("invite");
    this.board();
    $("#create").onclick = () => this.enter(false);
    $("#join").onclick = () => this.enter(true);
    $("#copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText($("input").value);
        $("#copy").textContent = "Copied!";
      } catch {
        $("input").select();
        this.error("Copy the selected link manually.");
      }
    };
    $("#share").hidden = !navigator.share;
    $("#share").onclick = () =>
      navigator.share({ url: $("input").value }).catch(() => {});
    $("#resign").onclick = () => {
      if (confirm("Resign this game?")) this.command("resign");
    };
    $("#copy-id").onclick = async () => {
      try {
        await navigator.clipboard.writeText(this.gameId);
        $("#copy-id").textContent = "ID copied";
        setTimeout(() => {
          $("#copy-id").textContent = "Copy game ID";
        }, 1800);
      } catch {
        this.error("Select and copy the game ID shown below the controls.");
      }
    };
    $("#sync").onclick = () => this.sync();
    $("#toggle").onclick = () => {
      this.paused = !this.paused;
      $("#toggle").textContent = this.paused
        ? "Reconnect"
        : "Simulate disconnect";
      if (this.paused) {
        this.stop();
        this.status("Offline");
      } else this.connect();
    };
    $("details").ontoggle = () => this.historyPage();
    document.addEventListener("visibilitychange", this.visibility);
    try {
      localStorage.setItem(prefix + "probe", "1");
      localStorage.removeItem(prefix + "probe");
      if (!this.gameId) {
        for (const key of Object.keys(localStorage).filter((k) =>
          k.startsWith(prefix),
        )) {
          const id = key.slice(prefix.length);
          if (!/^[\w-]{22}$/.test(id)) continue;
          const seat = load(id);
          const b = document.createElement("button");
          b.textContent = "Resume · " + cap(seat.you) + " · " + id.slice(0, 7);
          b.onclick = () => location.assign(url(id));
          $("#saved").append(b);
        }
        return;
      }
      $("#home").hidden = true;
      if (!/^[\w-]{22}$/.test(this.gameId)) return this.unavailable();
      this.record = load(this.gameId);
      if (this.record) {
        if (this.record.pending) {
          this.invite = this.record.invite;
          this.describe("Resuming game", "Checking your seat…");
          this.enter(true);
        } else {
          history.replaceState(null, "", url(this.gameId));
          this.connect();
        }
      } else if (this.invite) {
        this.describe("Game invitation", "Join as Black. White plays first.");
        $("#join").hidden = false;
      } else
        this.describe(
          "Seat unavailable",
          "Use the invitation link or return in the browser where you joined.",
        );
    } catch {
      this.error("Enable browser storage to play.");
      $("#home").hidden = true;
    }
  }
  disconnectedCallback() {
    document.removeEventListener("visibilitychange", this.visibility);
    this.stop();
  }
  visibility = () => {
    if (
      !document.hidden &&
      this.record &&
      !this.paused &&
      !this.record.pending &&
      !this.terminal
    )
      this.sync();
  };
  error(message) {
    this.$("#err").textContent = message;
  }
  describe(title, help) {
    for (const [selector, text] of [
      ["h1", title],
      ["p", help],
    ])
      if (this.$(selector).textContent !== text)
        this.$(selector).textContent = text;
  }
  save() {
    localStorage.setItem(prefix + this.gameId, JSON.stringify(this.record));
  }
  unavailable() {
    if (this.record?.key) removeKey(this.record.key).catch(() => {});
    if (this.gameId) localStorage.removeItem(prefix + this.gameId);
    this.terminal = true;
    this.stop();
    this.status("Unavailable");
    this.describe(
      "Game unavailable",
      "This game has expired or no longer exists.",
    );
    for (const s of ["#tools", "#invite", "#join", "details"])
      this.$(s).hidden = true;
  }
  async enter(join) {
    const btn = this.$(join ? "#join" : "#create");
    btn.disabled = true;
    this.error("");
    try {
      if (join) {
        // Persist the claim before sending so a lost response is safely retryable.
        this.record = load(this.gameId) || {
          you: "black",

          invite: this.invite,
          pending: true,
        };
        if (!this.record.pending) {
          location.replace(url(this.gameId));
          return;
        }
        this.record.key ??= await newKey();
        this.save();
      }
      const key = join ? this.record.key : await newKey();
      const response = await fetch(
        this.api + (join ? "/" + this.gameId + "/join" : ""),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            join
              ? { key, legacy: this.record.token, invite: this.record.invite }
              : { key },
          ),
          signal: AbortSignal.timeout(12000),
        },
      );
      const data = await response.json();
      if (!response.ok) {
        if (data.code === "GAME_UNAVAILABLE") return this.unavailable();
        if (
          join &&
          ["GAME_FULL", "INVALID_INVITE", "INVALID_REQUEST"].includes(data.code)
        ) {
          removeKey(key).catch(() => {});
          localStorage.removeItem(prefix + this.gameId);
          btn.hidden = true;
          this.describe(
            data.code === "GAME_FULL" ? "Game full" : "Invalid invitation",
            "Ask your friend to create a new game.",
          );
          return;
        }
        throw Error();
      }
      if (join) {
        delete this.record.pending;
        delete this.record.invite;
      } else {
        this.gameId = data.gameId;
        this.record = { you: "white", key, invite: data.invite };
      }
      this.save();
      history.replaceState(null, "", url(this.gameId));
      this.$("#home").hidden = btn.hidden = true;
      this.connect();
    } catch {
      btn.hidden = false;
      this.error("Unable to connect. Please retry.");
    } finally {
      btn.disabled = false;
    }
  }
  stop() {
    clearInterval(this.pulse);
    this.pulse = null;
    for (const t of [this.retry, this.deadline, this.pong]) clearTimeout(t);
    const old = this.ws;
    this.ws = null;
    old?.close();
  }
  status(label) {
    this.$("#link").textContent = label;
    this.ready = label === "Connected";
    this.from = null;
    this.$("#choice").replaceChildren();
    this.$("#sync").disabled = this.paused || !this.ready;
    this.$("#resign").disabled = !this.ready;
    if (!this.ready && !this.state)
      this.describe(label, "Connecting to the game…");
    if (
      this.state &&
      ["Offline", "Reconnecting", "Connecting", "Authenticating"].includes(
        label,
      )
    )
      this.describe(label, "Board locked until reconnected.");
    this.board();
  }
  connect() {
    if (!this.isConnected || this.paused || this.terminal) return;
    this.stop();
    this.status("Connecting");
    const endpoint = new URL(
      this.api + "/" + this.gameId + "/socket",
      location.href,
    );
    endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = (this.ws = new WebSocket(endpoint));
    this.watch();
    ws.onopen = () => {
      if (ws === this.ws) {
        this.status("Authenticating");
        this.send({ type: "hello" });
      }
    };
    ws.onclose = () => {
      if (ws === this.ws) this.recover();
    };
    ws.onmessage = async (e) => {
      if (ws !== this.ws) return;
      const m = JSON.parse(e.data);
      if (m.type === "challenge") {
        try {
          if (!this.record.key && this.record.token) {
            this.record.key = await newKey();
            this.save();
          }
          const auth = await proof(this.gameId, this.record, m.nonce);
          if (ws === this.ws) this.send(auth);
        } catch {
          if (ws !== this.ws) return;
          this.terminal = true;
          this.stop();
          this.status("Disconnected");
          this.describe(
            "Cannot resume",
            "This browser could not access the original signing key.",
          );
        }
        return;
      }
      this.log("←", m);
      if (m.type === "error") {
        this.error(m.code.replaceAll("_", " "));
        if (m.code === "GAME_UNAVAILABLE") return this.unavailable();
        if (["AUTH_FAILED", "UNSUPPORTED_PROTOCOL"].includes(m.code)) {
          this.terminal = true;
          this.stop();
          this.status("Disconnected");
          this.describe(
            "Cannot resume",
            "Return to the original browser or start a new game.",
          );
        }
        return;
      }
      if (m.type === "pong") {
        clearTimeout(this.pong);
        return;
      }
      if (m.type === "events") {
        for (const event of m.events) this.events[event.revision] = event;
        this.$("#history").textContent = this.events
          .map((e) =>
            [e.revision, e.seat, e.type, e.uci, e.result?.reason]
              .filter((x) => x != null)
              .join(" "),
          )
          .join("\n");
        if (m.hasMore) this.historyPage();
        return;
      }
      if (
        m.type !== "state" ||
        m.gameId !== this.gameId ||
        m.revision < (this.state?.revision ?? 0)
      )
        return;
      clearTimeout(this.deadline);
      this.attempt = 0;
      this.state = m;
      delete this.record.token;
      this.record.expiresAt = m.expiresAt;
      if (m.phase !== "waiting") delete this.record.invite;
      try {
        this.save();
      } catch {
        this.error("Unable to update saved game.");
      }
      this.render();
      if (Number.isSafeInteger(m.delivery))
        this.send({ type: "ack", delivery: m.delivery, revision: m.revision });
      if (!this.pulse)
        this.pulse = setInterval(() => {
          if (document.hidden) return;
          this.send({ type: "ping" });
          this.pong = setTimeout(() => this.recover(), 10000);
        }, 30000);
    };
  }
  recover() {
    this.stop();
    this.status("Reconnecting");
    if (!this.terminal && !this.paused)
      this.retry = setTimeout(
        () => this.connect(),
        Math.min(15000, 500 * 2 ** this.attempt++) + Math.random() * 350,
      );
  }
  watch() {
    clearTimeout(this.deadline);
    this.deadline = setTimeout(() => this.recover(), 12000);
  }
  send(m) {
    if (this.ws?.readyState !== 1) return this.recover();
    const frame = { v: 1, ...m };
    this.log("→", frame);
    this.ws.send(JSON.stringify(frame));
  }
  log(direction, m) {
    if (
      ![
        "ping",
        "pong",
        "sync",
        "ack",
        "state",
        "events",
        "history",
        "move",
        "resign",
        "error",
      ].includes(m.type)
    )
      return;
    const raw = JSON.stringify(m);
    this.logs.unshift(
      direction + " " + new TextEncoder().encode(raw).length + " B  " + raw,
    );
    this.logs.length = Math.min(60, this.logs.length);
    this.$("#log").textContent = this.logs.join("\n\n");
  }
  sync() {
    if (this.ws?.readyState !== 1) return this.connect();
    if (!this.ready) return;
    this.status("Synchronising");
    this.watch();
    this.send({ type: "sync" });
  }
  historyPage() {
    if (
      this.ready &&
      this.$("details").open &&
      this.events.length <= this.state.revision
    )
      this.send({ type: "history", afterRevision: this.events.length - 1 });
  }
  command(type, uci) {
    if (!this.ready) return;
    this.error("");
    this.status("Submitting");
    this.watch();
    this.send({ type, expectedRevision: this.state.revision, uci });
  }
  render() {
    const s = this.state,
      $ = this.$;
    this.status("Connected");
    $("#seat").textContent = "Playing as " + s.you;
    $("#tools").hidden = $("details").hidden = false;
    $("#resign").hidden = s.phase !== "active";
    $("#invite").hidden = !this.record.invite;
    if (this.record.invite)
      $("input").value = url(this.gameId, this.record.invite);
    else $("input").value = "";
    const mine = s.turn === s.you;
    if (s.phase === "waiting")
      this.describe(
        "Waiting for Black",
        "Send this link to your opponent. Anyone with the link can take the open seat.",
      );
    else if (s.result)
      this.describe(
        s.result.winner ? cap(s.result.winner) + " wins" : "Draw",
        cap(s.result.reason.replaceAll("_", " ")),
      );
    else
      this.describe(
        mine ? "Your turn" : "Waiting for " + cap(s.turn),
        (s.inCheck ? "Check. " : "") +
          (mine
            ? "Select a piece, then a highlighted square."
            : "You can close this tab and resume in this browser."),
      );
    $("#game-id").textContent = s.gameId;
    $("#debug").href = "/how-it-works.html?game=" + s.gameId + "&debug=1";
    $("#meta").textContent =
      "Game " +
      s.gameId.slice(0, 7) +
      " · " +
      (s.lastMove ? "Last move " + s.lastMove : "No moves yet");
    $("#info").textContent = [
      s.phase,
      "Revision " + s.revision,
      s.legal.length + " legal moves",
      s.inCheck ? "Check" : "No check",
      s.fen,
      "Expires " + s.expiresAt,
    ].join(" · ");
    this.historyPage();
  }
  board() {
    const s = this.state,
      $ = this.$,
      board = $(".board");
    const mine = !!(this.ready && s?.turn && s.turn === s.you);
    board.classList.toggle("turn", mine);
    if (this.mine !== mine) {
      this.mine = mine;
      this.dispatchEvent(new CustomEvent("turnchange", { detail: mine }));
    }
    const cells = (s?.fen || initial)
      .split(" ")[0]
      .replaceAll("/", "")
      .replace(/[1-8]/g, (n) => " ".repeat(+n));
    const moves = mine ? s.legal : [];
    const focus = this.shadowRoot.activeElement?.dataset.square;
    board.replaceChildren();
    for (let j = 0; j < 64; j++) {
      const i = s?.you === "black" ? 63 - j : j;
      const sq = "abcdefgh"[i % 8] + (8 - Math.floor(i / 8)),
        piece = cells[i].trim();
      const b = document.createElement("button");
      b.dataset.square = sq;
      b.className =
        "square" + (((i % 8) + Math.floor(i / 8)) % 2 ? " dark" : "");
      b.setAttribute(
        "aria-label",
        sq +
          (piece
            ? " " +
              (piece === piece.toLowerCase() ? "black " : "white ") +
              names[piece.toLowerCase()]
            : " empty"),
      );
      b.innerHTML =
        pieceSvg(piece) +
        (j % 8 === 0 ? '<span class="rank">' + sq[1] + "</span>" : "") +
        (j >= 56 ? "<span>" + sq[0] + "</span>" : "");
      if (s?.lastMove?.includes(sq)) b.classList.add("last");
      const targets = this.from
        ? moves.filter((m) => m.startsWith(this.from + sq))
        : [];
      if (targets.length) {
        b.classList.add("target");
        if (piece) b.classList.add("capture");
      }
      if (this.from === sq) b.classList.add("selected");
      b.disabled = !targets.length && !moves.some((m) => m.startsWith(sq));
      b.onclick = () => {
        $("#choice").replaceChildren();
        if (targets.length === 1) return this.command("move", targets[0]);
        if (targets.length) {
          for (const move of targets) {
            const option = document.createElement("button");
            option.setAttribute("aria-label", "Promote to " + names[move[4]]);
            option.innerHTML = pieceSvg(
              s.you === "white" ? move[4].toUpperCase() : move[4],
            );
            option.onclick = () => this.command("move", move);
            $("#choice").append(option);
          }
          $("#choice button").focus();
          return;
        }
        this.from = this.from === sq ? null : sq;
        this.board();
      };
      board.append(b);
      if (sq === focus) b.focus({ preventScroll: true });
    }
  }
}
customElements.define("chess-game", ChessGame);
