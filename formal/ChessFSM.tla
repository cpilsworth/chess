--------------------------- MODULE ChessFSM ---------------------------
EXTENDS Integers, Sequences, TLC

VARIABLE game
Seats == {"white", "black"}
Other(p) == IF p = "white" THEN "black" ELSE "white"
Mate == <<"f2f3","e7e5","g2g4","d8h4">>
Open == <<"e2e4","e7e5","g2g4","b8c6">>
Lines == {Mate, Open}
Prefix(s,n) == SubSeq(s,1,n)
\* Only these continuations are in scope. Absence does not imply illegality.
Choices(b) == {line[Len(b)+1] : line \in
                {s \in Lines : Len(b) < Len(s) /\ Prefix(s,Len(b)) = b}}
Bad == "a1a8"
Commands(g) == Choices(g.board) \cup {Bad,"resign","join","wrongInvite"}
Initial == [rev |-> 0, phase |-> "waiting", turn |-> "none",
            winner |-> "none", board |-> <<>>, log |-> <<"create">>]
Init == game = Initial

Commit(g,p,m) ==
  LET b == IF m \in {"join","resign"} THEN g.board ELSE Append(g.board,m)
      won == m = "resign" \/ b = Mate
  IN [rev |-> g.rev + 1, log |-> Append(g.log,<<p,m>>), board |-> b,
      phase |-> IF won THEN "finished" ELSE "active",
      turn |-> IF won THEN "none" ELSE Other(p),
      winner |-> IF won THEN (IF m = "resign" THEN Other(p) ELSE p)
                 ELSE "none"]

Apply(g,p,m,r) ==
  IF m = "join" THEN
    IF p = "black" /\ g.phase = "waiting" THEN Commit(g,p,m) ELSE g
  ELSE IF g.phase # "active" \/ r # g.rev \/ p \notin Seats THEN g
  ELSE IF m = "resign" \/ (p = g.turn /\ m \in Choices(g.board))
       THEN Commit(g,p,m) ELSE g

\* A join has no expectedRevision. "guest" represents a failed seat check.
Actors == Seats \cup {"guest"}
Revisions(g) == 0..(g.rev+1)
Step == \E p \in Actors, m \in Commands(game), r \in Revisions(game) :
           game' = Apply(game,p,m,r)
Legal(g,p) == IF g.turn = p THEN Choices(g.board) ELSE {}

\* Independent oracle derived from the durable event prefix.
Player(i) == IF i % 2 = 1 THEN "white" ELSE "black"
ReplayOK(g) ==
  LET n == Len(g.log)
      resigned == IF n > 2 THEN g.log[n][2] = "resign" ELSE FALSE
      last == IF resigned THEN n-1 ELSE n
      b == [i \in 1..(last-2) |-> g.log[i+2][2]]
      ended == resigned \/ b = Mate
  IN /\ g.log[1] = "create" /\ g.rev = n-1
     /\ IF n = 1 THEN g = Initial ELSE
          /\ g.log[2] = <<"black","join">>
          /\ g.board = b
          /\ \E s \in Lines : Len(b) <= Len(s) /\ Prefix(s,Len(b)) = b
          /\ \A i \in 1..Len(b) : g.log[i+2][1] = Player(i)
          /\ g.phase = (IF ended THEN "finished" ELSE "active")
          /\ g.turn = (IF ended THEN "none" ELSE Player(Len(b)+1))
          /\ g.winner = (IF resigned THEN Other(g.log[n][1])
                          ELSE IF b = Mate THEN "black" ELSE "none")
HistoryConsistent == ReplayOK(game)
ProjectionSafe == \A p \in Seats :
  (game.phase # "active" \/ game.turn # p) => Legal(game,p) = {}

\* Check every input including rejected self-loops, even when TLC deduplicates states.
DecisionOK(g,p,m,r) ==
  LET after == Apply(g,p,m,r)
      accept == \/ (g.rev = 0 /\ m = "join" /\ p = "black")
                \/ (p \in Seats /\ g.phase = "active" /\ r = g.rev /\
                     (m = "resign" \/ (p = Player(g.rev) /\ m \in Choices(g.board))))
  IN IF accept THEN /\ after.rev = g.rev+1
                    /\ after.log = Append(g.log,<<p,m>>)
     ELSE after = g
Decisions == \A p \in Actors, m \in Commands(game), r \in Revisions(game) :
               DecisionOK(game,p,m,r)
=======================================================================
