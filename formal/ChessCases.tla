--------------------------- MODULE ChessCases ---------------------------
EXTENDS ChessFSM
\* Export observable reducer cases. The Worker handles authentication and
\* fixes the actor of a join to Black before the reducer runs.
Outcome(g) == <<Tail(g.log), g.rev, g.phase, g.turn, g.winner, g.board>>
Cases == \A p \in Seats, m \in Commands(game), r \in Revisions(game) :
  IF m \in {"join","wrongInvite"} /\ (p # "black" \/ r # 0)
  THEN TRUE
  ELSE PrintT(<<Tail(game.log),p,m,r,Outcome(Apply(game,p,m,r))>>)
=========================================================================
