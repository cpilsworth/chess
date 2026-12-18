import { diagnosticSteps, mountDebugger } from "./debugger.js";
import { describe, outcome } from "./replay.js";
import { pieceSvg } from "./chess-pieces.js";
const $ = (selector) => document.querySelector(selector);
$("#logo").innerHTML = pieceSvg("n");
// Revision is a game property. A step may change only the connection or UI.
const exampleSteps = [
  {
    rev: 0,
    chapter: "Storage",
    title: "One game, one durable record",
    copy: "White creates a game. A Cloudflare Worker uses the random game ID to find a Durable Object dedicated to this match. It saves the first event in SQLite, alongside the phase, credential hashes, result and expiry time.",
    kind: "White → Worker",
    message:
      "POST /api/games  →  game ID + private White token + single-use invitation",
    left: "Create",
  },
  {
    rev: 1,
    chapter: "Connections",
    title: "Two browsers join the same game",
    copy: "Black claims the invitation. Each browser keeps its own seat token in localStorage and authenticates over a separate WebSocket. The server sends both players the same position, but only White gets the 20 opening moves.",
    kind: "Each browser → server",
    message: '{"v":1,"type":"auth","token":"<private seat token>"}',
    left: "State",
    right: "Join",
  },
  {
    rev: 1,
    chapter: "Rendering",
    title: "White selects the pawn on f2",
    copy: "The Web Component reads the piece placement from FEN, a compact description of the position. It draws SVG pieces on 64 buttons and filters the server’s legal moves for f2. Selecting a piece changes only White’s screen.",
    kind: "Local selection",
    message: "f2 → f3 or f4   ·   No network request   ·   Revision unchanged",
    select: "f2",
  },
  {
    rev: 1,
    chapter: "Command",
    title: "White requests f2 → f3",
    copy: "The browser sends the move with the revision it saw. It locks the board while it waits. The server checks White’s seat, the current revision, whose turn it is and whether the move is legal. Both boards still show the previous position.",
    kind: "White → server",
    message: '{"v":1,"type":"move","expectedRevision":1,"uci":"f2f3"}',
    left: "Move",
    pending: true,
  },
  {
    rev: 2,
    chapter: "Commit",
    title: "The server saves the move first",
    copy: "The server replays the stored moves with chess.js, accepts f2f3 and commits revision 2. It then sends a complete snapshot to each player. Both components redraw the board. Black sees the ranks reversed and can now move.",
    kind: "Server → both",
    message:
      "revision 2   ·   lastMove f2f3   ·   White gets 0 legal moves   ·   Black gets 20",
    left: "State",
    right: "State",
  },
  {
    rev: 3,
    chapter: "Reply",
    title: "Black answers e7 → e5",
    copy: "Black’s board is rotated, but the move uses the same square names on both screens. Each browser replaces its previous snapshot. White’s board lights up and the game page announces the turn.",
    kind: "Black → server",
    message: '{"v":1,"type":"move","expectedRevision":2,"uci":"e7e5"}',
    left: "State",
    right: "Move",
  },
  {
    rev: 3,
    chapter: "Disconnect",
    title: "Black loses the connection",
    copy: "Each visible browser pings the server every 30 seconds. If no reply arrives within 10 seconds, it locks the board and retries the connection. Black still sees the last position. The game stays active and the revision does not change.",
    kind: "Connection only",
    message:
      "Black offline   ·   Last received revision 3   ·   White can still move",
    offline: true,
  },
  {
    rev: 4,
    chapter: "Out of sync",
    title: "White plays while Black is offline",
    copy: "White moves g2 → g4. Compare the two boards. White and the server have reached revision 4, while Black still shows revision 3. The server is waiting for Black, even though Black has not received the new position.",
    kind: "Server → White only",
    message: "revision 4   ·   lastMove g2g4   ·   Black missed this snapshot",
    offline: true,
    left: "State",
  },
  {
    rev: 4,
    chapter: "Recovery",
    title: "Black catches up in one message",
    copy: "Black reconnects and authenticates with the saved seat token. The server sends the entire current position and Black’s legal moves. The browser replaces its old state without replaying missed commands. The game revision stays at 4.",
    kind: "Server → Black",
    message: "state   ·   revision 4   ·   turn black   ·   lastMove g2g4",
    right: "State",
  },
  {
    rev: 4,
    chapter: "Resync",
    title: "Resync repairs the display",
    copy: "Black presses Resync. The server returns revision 4 again. The component accepts an equal revision to rebuild the board and ignores older snapshots. A move based on an old revision would be rejected with STALE_REVISION.",
    kind: "Black → server",
    message: '{"v":1,"type":"sync"}   →   complete state at revision 4',
    right: "Sync",
  },
  {
    rev: 5,
    chapter: "Result",
    title: "Queen to h4. Checkmate.",
    copy: "Black plays d8 → h4. The server records the result with the move, clears the turn and sends both players empty legal lists. The final board is read-only. Seven days after the last game change, the server removes the saved game.",
    kind: "Server → both",
    message:
      '{"phase":"finished","turn":null,"legal":[],"result":{"winner":"black","reason":"checkmate"}}',
    left: "State",
    right: "State",
  },
];
function draw(seat, frame, step) {
  const panel = $("#" + seat),
    board = panel.querySelector(".board");
  const count = step.row?.online[seat];
  const offline = step.row ? !count : seat === "black" && step.offline;
  const pending = seat === "white" && step.pending;
  const active =
    frame?.turn === seat &&
    !offline &&
    !pending &&
    (!step.row || frame.revision === step.rev);
  panel.classList.toggle("active", active);
  panel.classList.toggle("off", !!offline);
  panel.querySelector(".seat span").textContent = !frame
    ? "Not joined"
    : offline
      ? "Offline"
      : pending
        ? "Sending"
        : active
          ? "To move"
          : step.replay
            ? "View"
            : "Connected";
  if (step.row)
    panel.querySelector(".seat span").textContent = count
      ? count + " online"
      : seat === "black" && !step.rev
        ? "Not joined"
        : "Offline";
  panel.querySelector(".summary").innerHTML = frame
    ? "<span>Rev " +
      frame.revision +
      "</span><span>" +
      (offline || pending ? "Locked" : frame.legal.length + " legal moves") +
      "</span>"
    : "<span>No snapshot yet</span>";
  if (step.row && frame)
    panel.querySelector(".summary").textContent =
      "Ack r" +
      frame.revision +
      (frame.revision < step.rev ? " · Behind" : " · Current");
  board.classList.toggle("empty", !frame);
  board.replaceChildren();
  board.setAttribute(
    "aria-label",
    frame
      ? seat +
          " board, revision " +
          frame.revision +
          ", last move " +
          (frame.lastMove || "none")
      : "Awaiting invitation",
  );
  if (!frame) {
    board.innerHTML = step.row
      ? "<strong>No acknowledgement</strong>"
      : "<strong>Waiting to join</strong>";
    return;
  }
  const pieces = frame.fen
    .split(" ")[0]
    .replaceAll("/", "")
    .replace(/[1-8]/g, (n) => " ".repeat(+n));
  for (let i = 0; i < 64; i++) {
    const k = seat === "white" ? i : 63 - i;
    const sq = "abcdefgh"[k % 8] + (8 - Math.floor(k / 8));
    const cell = document.createElement("div");
    if ((Math.floor(k / 8) + (k % 8)) % 2) cell.classList.add("dark");
    if (frame.lastMove?.includes(sq) || (active && step.select === sq))
      cell.classList.add("marked");
    if (active && step.select && frame.legal.includes(step.select + sq))
      cell.classList.add("target");
    cell.innerHTML = pieceSvg(pieces[k]);
    board.append(cell);
  }
}
function wire(id, label, away) {
  const line = $(id);
  line.classList.toggle("off", away);
  const incoming = [
    "Create",
    "Join",
    "Move",
    "Sync",
    "Ack",
    "Auth",
    "Command",
  ].includes(label);
  const right = (id === "#left") === incoming;
  const arrow = '<path d="M90 3L98 9L90 15"/>';
  line.innerHTML =
    (away ? label || "Offline" : label || "WebSocket") +
    '<svg viewBox="0 0 100 18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M0 9H100" ' +
    (away ? 'stroke-dasharray="4 5"' : "") +
    "/>" +
    (away
      ? ""
      : (right || !label ? arrow : "") +
        (!right || !label
          ? '<g transform="translate(100 0) scale(-1 1)">' + arrow + "</g>"
          : "")) +
    "</svg>";
}
function present(frames, replay = false, rows = null) {
  const steps = rows
    ? diagnosticSteps(rows)
    : replay
      ? frames.map(describe)
      : exampleSteps;
  const timeline = $("#timeline");
  if (replay) {
    $("#caption").textContent =
      "Read-only replay · Reload to fetch newer moves";
    $("#inspect p").textContent =
      "The server reconstructed these views from accepted events. Connection changes and rejected commands are private to seated players.";
    $("#progress").hidden = true;
    timeline.hidden = false;
    timeline.max = steps.length - 1;
    timeline.oninput = () => go(Number(timeline.value));
    if (steps.length === 1)
      timeline.disabled = $("#auto").disabled = $("#next").disabled = true;
  }

  const inspectEvent = rows ? mountDebugger(rows, go, frames) : null;
  $("#journal").hidden = !rows;
  let current = 0,
    timer;
  const buttons = replay
    ? []
    : steps.map((s, i) => {
        const btn = document.createElement("button");
        btn.title = s.title;
        btn.setAttribute("aria-label", "Step " + (i + 1) + " · " + s.title);
        btn.onclick = () => go(i);
        $("#progress").append(btn);
        return btn;
      });
  function pause() {
    clearInterval(timer);
    timer = null;
    $("#auto").textContent = "Play";
  }
  function go(n, automatic = false) {
    current = Math.max(0, Math.min(steps.length - 1, n));
    const s = steps[current],
      end = current === steps.length - 1;
    if (!automatic || end) pause();
    const { white, black } = frames[s.rev];
    const events = replay
      ? frames.slice(0, s.rev + 1).map((f) => f.event)
      : frames[s.rev].events;
    timeline.value = current;
    const visibleWhite = rows ? frames[s.row.seen.white]?.white : white;
    const visibleBlack = rows
      ? frames[s.row.seen.black]?.black
      : s.offline
        ? frames[3].black
        : black;
    inspectEvent?.(current, {
      revision: s.rev,
      fen: white.fen,
      phase: white.phase,
      turn: white.turn,
      result: white.result,
    });
    $("#prev").disabled = current === 0;
    $("#next").textContent = end ? "Restart ↺" : "Next →";
    $("#step").textContent =
      String(current + 1).padStart(2, "0") + " / " + steps.length;
    $("#chapter").textContent = "How it works · " + s.chapter;
    $("h1").textContent = s.title;
    for (const field of ["copy", "kind", "message"])
      $("#" + field).textContent = s[field];
    buttons.forEach((b, i) => {
      b.classList.toggle("past", i < current);
      if (i === current) b.setAttribute("aria-current", "step");
      else b.removeAttribute("aria-current");
    });
    draw("white", visibleWhite, s);
    draw("black", visibleBlack, s);
    wire("#left", s.left, rows ? !s.row.online.white : false);
    wire(
      "#right",
      black ? s.right : "Invite",
      rows ? !s.row.online.black : !black || !!s.offline,
    );
    $("#revision").textContent = "Revision " + s.rev + " · " + white.phase;
    $("#phase").textContent = white.result
      ? outcome(white.result)
      : white.turn
        ? white.turn === "white"
          ? "White to move"
          : "Black to move"
        : "Waiting for Black";
    $("#history").replaceChildren(
      ...events.map((e) => {
        const li = document.createElement("li");
        const rev = document.createElement("span");
        rev.textContent = "r" + e.revision;
        li.append(
          rev,
          e.uci
            ? e.seat + " · " + e.uci
            : e.type === "create"
              ? "White creates"
              : e.type === "resign"
                ? e.seat + " resigns"
                : "Black joins",
        );
        return li;
      }),
    );
    $("#history").scrollTop = $("#history").scrollHeight;
    for (const [id, data] of [
      ["wdata", visibleWhite],
      ["dbdata", events],
      ["bdata", visibleBlack],
    ])
      $("#" + id).textContent = data
        ? JSON.stringify(data, null, 2)
        : "No snapshot yet";
  }
  $("#prev").onclick = () => go(current - 1);
  $("#next").onclick = () => go((current + 1) % steps.length);
  $("#auto").onclick = () => {
    if (timer) return pause();
    if (current === steps.length - 1) go(0);
    $("#auto").textContent = "Pause";
    timer = setInterval(() => go(current + 1, true), replay ? 2500 : 8500);
  };
  document.addEventListener("keydown", (e) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLSelectElement ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    )
      return;
    if (e.key === "ArrowRight") go(current + 1);
    if (e.key === "ArrowLeft") go(current - 1);
  });
  $("#inspect").ontoggle = () => {
    if ($("#inspect").open) pause();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
  });
  go(rows ? rows.length - 1 : 0);
}
const input = $("#game");
const valid = (id) => /^[a-zA-Z0-9_-]{22}$/.test(id);
const invalid = "Enter the full 22-character game ID from Copy game ID.";
$("#source").onsubmit = (e) => {
  e.preventDefault();
  const id = input.value.trim();
  if (id && !valid(id)) {
    $("#problem").textContent = invalid;
    input.focus();
    return;
  }
  location.assign(location.pathname + (id ? "?game=" + id : ""));
};
async function load() {
  const id = new URLSearchParams(location.search).get("game")?.trim();
  if (id) {
    input.value = id;
    $("#copy").textContent = "Loading saved moves…";
    if (
      valid(id) &&
      new URLSearchParams(location.search).get("debug") === "1"
    ) {
      try {
        const token = JSON.parse(
          localStorage.getItem("correspondence:" + id),
        )?.token;
        if (!token) throw Error("seat");
        const r = await fetch("/api/games/" + id + "/diagnostics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          signal: AbortSignal.timeout(20000),
        });
        if (!r.ok) throw Error(r.status === 403 ? "seat" : "load");
        const { frames, timeline } = await r.json();
        if (timeline.length) present(frames, true, timeline);
        else {
          $("#problem").textContent =
            "No diagnostics recorded yet. Showing the move replay.";
          present(frames, true);
        }
        return;
      } catch (e) {
        $("#problem").textContent =
          e.message === "seat"
            ? "Private diagnostics require a valid player seat in this browser. Showing the example."
            : "Could not load diagnostics. Showing the example.";
        present(await (await fetch("/example.json")).json());
        return;
      }
    }
    if (!valid(id)) $("#problem").textContent = invalid;
    else
      try {
        const response = await fetch("/api/games/" + id + "/replay", {
          method: "POST",
          body: "{}",
          signal: AbortSignal.timeout(20000),
        });
        if (response.ok) {
          const { frames } = await response.json();
          present(frames, true);
          return;
        }
        $("#problem").textContent =
          response.status === 404
            ? "Game not found or expired."
            : response.status === 429
              ? "Too many requests. Please wait a minute."
              : "Could not load this game.";
      } catch {
        $("#problem").textContent = "Could not load this game.";
      }
    $("#problem").textContent += " Showing the example.";
  }
  const response = await fetch("/example.json");
  present(await response.json());
}
load().catch(() => {
  $("#copy").textContent =
    "The example could not load. Reload this page to try again.";
});
