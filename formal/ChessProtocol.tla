------------------------- MODULE ChessProtocol -------------------------
EXTENDS ChessFSM
VARIABLES online, seen
vars == <<game,online,seen>>
\* A snapshot ID identifies a unique committed prefix for this game and seat.
\* -1 means no snapshot yet. Black can only connect after claiming the seat.
Begin == /\ Init /\ online = {} /\ seen = [p \in Seats |-> -1]
Connect(p) == /\ p \notin online /\ (p = "white" \/ game.rev > 0)
              /\ online' = online \cup {p} /\ UNCHANGED <<game,seen>>
Disconnect(p) == /\ p \in online /\ online' = online \ {p}
                 /\ UNCHANGED <<game,seen>>
\* Overapproximate delay, loss and duplication by permitting any historic frame.
Receive(p,r) ==
  /\ p \in online /\ r \in (IF p = "white" THEN 0 ELSE 1)..game.rev
  /\ seen' = [seen EXCEPT ![p] = IF r >= @ THEN r ELSE @]
  /\ UNCHANGED <<game,online>>
Refresh(p) == Receive(p,game.rev)
\* A command can arrive after the sender disconnected. Allow any signed-in
\* seat to submit any revision in the domain, including concurrent stale moves.
Write ==
  /\ \E p \in Seats, m \in Commands(game), r \in Revisions(game) :
       game' = Apply(game,p,m,r)
  /\ UNCHANGED <<online,seen>>
Next == Write \/ (\E p \in Seats : Connect(p) \/ Disconnect(p) \/
                    (\E r \in 0..game.rev : Receive(p,r)))
Spec == Begin /\ [][Next]_vars /\ (\A p \in Seats : WF_vars(Refresh(p)))
NoFuture == \A p \in Seats : seen[p] \in -1..game.rev
NoRollback == [][\A p \in Seats : seen'[p] >= seen[p]]_vars
AppendOnly == [][game' = game \/
   (game'.rev = game.rev+1 /\ Prefix(game'.log,Len(game.log)) = game.log)]_vars
FinalStable == [][game.phase = "finished" => game' = game]_vars
CatchUp == \A p \in Seats : (<>[](p \in online)) => <>[](seen[p] = game.rev)
========================================================================
