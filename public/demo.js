import "./chess-game.js";
document
  .querySelector("chess-game")
  .addEventListener(
    "turnchange",
    (e) =>
      (document.title =
        (e.detail ? "Your turn · " : "") + "Correspondence · Chess"),
  );
