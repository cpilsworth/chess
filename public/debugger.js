const $ = (selector) => document.querySelector(selector);
const title = (s) => s[0].toUpperCase() + s.slice(1);
const labels = {
  commit: "Committed",
  connect: "Connected",
  disconnect: "Disconnected",
  request: "Command",
  reject: "Rejected",
  send: "Snapshot sent",
  ack: "Acknowledged",
  sync: "Resync requested",
};
const actions = {
  connect: "Auth",
  disconnect: "Offline",
  request: "Command",
  reject: "Error",
  send: "State",
  ack: "Ack",
  sync: "Sync",
  commit: "Saved",
};

function explain(row) {
  const {
    seat,
    revision,
    expectedRevision,
    code,
    received,
    delivery,
    uci,
    event,
    command,
    reason,
  } = row;
  const who = title(seat);
  const descriptions = {
    connect:
      who +
      " authenticated a socket. The board shows the last snapshot this seat acknowledged, if any.",
    disconnect:
      "The server observed a socket closing. This does not release the seat or change the turn.",
    request:
      who +
      " requested " +
      (uci || command) +
      " against revision " +
      (expectedRevision ?? "unknown") +
      ". The server still holds revision " +
      revision +
      ".",
    commit:
      "SQLite saved the " +
      event +
      (uci ? " " + uci : "") +
      " at revision " +
      revision +
      ". Each browser advances here only when it reports applying the snapshot.",
    reject:
      (uci || command) +
      " was rejected (" +
      code +
      "). The server kept revision " +
      revision +
      " and will send the current position to " +
      seat +
      ".",
    sync:
      who +
      " requested a fresh snapshot. Reading the position does not increment the revision.",
    send:
      "The server queued revision " +
      revision +
      " for " +
      seat +
      " (" +
      reason +
      "). The client view stays on its last acknowledgement until the browser replies.",
    ack:
      who +
      " reported applying revision " +
      received +
      " from delivery #" +
      delivery +
      ". This is a client report, not a guarantee about the screen.",
  };
  return descriptions[row.type];
}

export function diagnosticSteps(rows) {
  return rows.map((row) => ({
    row,
    rev: row.revision,
    replay: true,
    chapter: "Time travel debugger",
    title: title(row.seat) + " · " + labels[row.type],
    copy: explain(row),
    kind: "#" + row.seq + " · " + row.time.slice(11, 23) + " UTC",
    message: [
      row.time.slice(0, 10),
      row.connection && "Socket " + row.connection,
      "Server r" + row.revision,
      ...["white", "black"].map(
        (p) =>
          title(p) + " " + (row.seen[p] === null ? "—" : "r" + row.seen[p]),
      ),
    ]
      .filter(Boolean)
      .join("  ·  "),
    [row.seat === "white" ? "left" : "right"]: actions[row.type],
  }));
}

function changes(before, after, frames) {
  if (!before) return "First retained event";
  const differences = [];
  const compare = (label, a, b) => {
    if (a !== b)
      differences.push(label + " " + (a ?? "—") + " → " + (b ?? "—"));
  };
  compare("Server revision", before.revision, after.revision);
  const prev = frames[before.revision].white;
  const current = frames[after.revision].white;
  compare("Turn", prev.turn, current.turn);
  compare("Phase", prev.phase, current.phase);
  for (const seat of ["white", "black"]) {
    compare(title(seat) + " sockets", before.online[seat], after.online[seat]);
    compare(
      title(seat) + " acknowledged revision",
      before.seen[seat],
      after.seen[seat],
    );
  }
  return (
    differences.join("  ·  ") ||
    "No change to game revision, connections or acknowledged boards."
  );
}
export function mountDebugger(rows, go, frames) {
  document.title = "Time travel debugger · Correspondence";
  $("#debug-controls").hidden = false;
  $("#timeline").setAttribute("aria-label", "Diagnostic event");
  $("#caption").textContent =
    "Private diagnostics · Last acknowledgement per seat across all tabs";
  $("#inspect summary").textContent =
    "Inspect event, server state and acknowledged snapshots";
  $("#inspect p").textContent =
    "A seat can have several sockets. The last acknowledgement for each seat determines its board. Missing replies and abrupt shutdowns can leave gaps.";
  $("#privacy").textContent =
    "Private to seated players. Loading a game ID opens the public move replay.";
  $("#source button").textContent = "Move replay";
  $("#refresh").onclick = () => location.reload();
  $("#latest").onclick = () => go(rows.length - 1);
  const list = $("#records");
  const buttons = rows.map((r, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.type = r.type;
    b.textContent = [
      "#" + r.seq,
      r.time.slice(11, 23),
      title(r.seat),
      labels[r.type],
      r.uci || r.code || r.reason || r.event || "",
      "r" + r.revision,
    ].join("  ");
    b.onclick = () => go(i);
    list.append(b);
    return b;
  });
  $("#filter").onchange = () => {
    const filter = $("#filter").value;
    buttons.forEach(
      (b, i) =>
        (b.hidden = !!filter && !filter.split(",").includes(rows[i].type)),
    );
    $("#no-events").hidden = buttons.some((b) => !b.hidden);
  };
  $("#range").textContent =
    rows.length +
    " events · " +
    (rows[0].seq > 1 ? "Older diagnostics trimmed" : "Since recording began");
  let previous;
  return (i, state) => {
    previous?.removeAttribute("aria-current");
    const b = buttons[i];
    previous = b;
    b.setAttribute("aria-current", "step");
    if (!b.hidden) list.scrollTop = b.offsetTop - list.clientHeight / 2;
    $("#delta").hidden = false;
    $("#delta").textContent = changes(rows[i - 1], rows[i], frames);
    $("#event-data").hidden = false;
    $("#event-data pre").textContent = JSON.stringify(
      { diagnostic: rows[i], server: state },
      null,
      2,
    );
  };
}
