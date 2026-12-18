const name = (seat) => (seat === "white" ? "White" : "Black");
export const outcome = (result) =>
  result.winner ? name(result.winner) + " wins" : "Draw";

export function describe({ event, white, black }) {
  const { revision: rev, seat, type, uci, result } = event;
  const player = name(seat);
  const step = {
    rev,
    chapter: "Game replay",
    kind: "Stored event",
    message: JSON.stringify(event),
    left: "State",
    right: "State",
    replay: true,
  };
  if (type === "create")
    return {
      ...step,
      title: "White creates the game",
      copy: "The Durable Object records the initial position as a creation event. The board stays locked until Black joins.",
      left: "Create",
    };
  if (type === "join")
    return {
      ...step,
      title: "Black joins the game",
      copy: "Both browsers receive the opening position. White receives the legal moves for the first turn.",
      right: "Join",
    };
  const title =
    type === "resign"
      ? player + " resigns"
      : player +
        " plays " +
        uci.slice(0, 2) +
        " → " +
        uci.slice(2, 4) +
        (uci[4] ? " = " + uci[4].toUpperCase() : "");
  const copy = result
    ? outcome(result) +
      " · " +
      result.reason.replaceAll("_", " ") +
      ". The result is stored with this event. Both boards are locked."
    : (white.inCheck ? "Check. " : "") +
      name(white.turn) +
      " can now choose from " +
      (white.turn === "white" ? white.legal.length : black.legal.length) +
      " legal moves. Both views show revision " +
      rev +
      ".";
  return { ...step, title, copy };
}
