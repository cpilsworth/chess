# Two-player chess · Codex implementation brief

Build and test a minimal working example in a standalone GitHub repository with a reusable Web Component. Two people open separate browsers, join one game and take turns. Demonstrate how a central finite state machine can tell a rules-free Web Component exactly what the current player may do. Prioritise an easy-to-inspect protocol and reliable recovery. Implement the code, tests and documentation. Run locally and report what passed. Leave cloud deployment to the owner.

## What the demo should feel like

1. Alice clicks **Create game**, gets White and clicks **Copy game link** to share the unique URL. Her board says “Waiting for Black” and is locked.
2. Bob opens the link and clicks **Join as Black**. Both boards show the starting position. Alice sees “Your turn” and Bob sees “Waiting for White”.
3. Alice selects e2. Only e3 and e4 become available destinations. She clicks e4. The board locks while the server decides. Both boards then show the pawn on e4. Bob gets a visible and screen-reader turn notification. Alice cannot move again.
4. Bob closes the browser. Alice can still move on her turn. Bob returns tomorrow in the same browser profile using the game URL or the saved games list. He keeps his seat. After reconnecting he sees the current position and can continue. Either player can click **Resync** at any time.
5. A collapsible developer panel shows connection status, seat, game revision, last accepted move, legal move count and the last sanitised state message. This is the main teaching aid. Keep credentials out of it.

## Architecture and scope

- Use a Cloudflare Worker serving static files and routing requests to one SQLite-backed Durable Object per game ID. Use Wrangler for local development. Keep the UI and API on one origin.
- Use a chess rules library such as chess.js on the server only. Use standard chess from the initial position. Include resignation. Defer draw offers, undo, clocks, rematches and spectators. Support check, castling, en passant, promotion including underpromotion, checkmate and stalemate. For this demo use the library's automatic draw behaviour and document any differences from tournament claims. No clocks, accounts, spectators, chat, computer opponents, push service or background notifications.
- The client is a native ES module registering a native custom element. No client dependencies, framework, bundler, chess engine, external fonts or CDN. Use HTML, CSS, the supplied inline SVG chess pieces and browser APIs. Serve the module directly.
- Use JSON over one WebSocket per connected component. Send a complete, seat-specific snapshot after every accepted transition, on connection and on resync. Chess positions are small. A full replacement lets a browser recover without replaying events or interpreting special moves. Omit history and private credentials from snapshots. Do not implement deltas in v1.

## Game lifecycle and storage

| Current phase | Event and guard | Result |
| --- | --- | --- |
| Absent | Create | Waiting, White seated, revision 0 |
| Waiting | Valid invitation redeemed once | Active, White to move, revision 1 |
| Active | Seated mover, current revision, legal move | Apply once, advance revision, change turn or finish |
| Active | Either authenticated player resigns at the current revision | Finished, opponent wins, increment once |
| Waiting, active or finished | Inactive for seven days | Expired, remove game data and deny access |
| Any existing unexpired phase | Connect, disconnect or sync | Preserve position, seats and revision |
| Finished | Move | Reject, preserve result |

Store the game ID, seat credential hashes, invitation hash and redemption status, phase, revision, ordered accepted UCI moves and result durably. Rebuild the server engine by replaying moves from the initial position on cold start. Loading the latest FEN alone loses repetition history. Cache only as an optimisation. Never reset a game because both sockets closed.

Serialise each mutation. Check seat, revision, phase, turn and legality against current state and persist the update atomically before broadcasting. Avoid unrelated asynchronous work between checking and committing. On storage failure discard speculative changes. Never publish an uncommitted state. If using WebSocket hibernation, restore socket-to-seat associations on wake.

## Asynchronous play and expiry

Keep connection state separate from game state. A player may move while their opponent is offline. Publish to connected sessions for both seats, including multiple tabs. Offline players catch up on next connection. No connection event changes the turn.

Set expiresAt to the server time plus 168 hours on creation, successful first join, each accepted move and resignation. Finished games remain read-only until expiry. Reads, retries, reconnects, heartbeats and invalid commands do not extend the deadline. Schedule a Durable Object alarm, recheck the stored deadline on wake and enforce it on every request and command even if cleanup is delayed. On expiry close sockets, delete stored game data and leave the ID unusable. Treat missing and expired games alike. Show “Game expired or unavailable” and remove the corresponding local credentials. Never silently start a replacement game.

## Joining and resuming

- POST /api/games creates a game and returns gameId, a private White seat token and a separate single-use Black invitation. Generate independent values on the server with crypto.getRandomValues. Use 16 random bytes for the game ID and 32 each for the invitation and White token. Encode as unpadded base64url. Create only if absent and retry on ID collision.
- Give each game one shareable absolute URL of the form https://<host>/?game=<gameId>#invite=<invitation>. Build it from the current page origin and pathname so embedded and local demos work. Show it to White while waiting. Provide **Copy game link**, selectable text as a fallback and native Share where supported. Keep the waiting invitation in the creator’s localStorage across refreshes. Explain that anyone with this link can take the open seat. Never share either seat token.
- Opening a link, fetching a preview or refreshing must never claim a seat. First resume any existing seat for this game. Otherwise show **Join as Black**. Only on explicit click POST /api/games/ID/join with the invitation in the JSON body. Check the invitation hash for this game and atomically grant Black to the first valid claimant. Make joining retryable even after a lost response. Before posting, the joining browser generates and persists a private 32-byte random claim secret for this game. Send it with the invitation over HTTPS. The server uses that secret as Black’s seat token and stores only its hash with the winning claim. Return a success acknowledgement. An exact retry with the same invitation and secret returns success without another revision. A different claimant gets GAME_FULL. On interrupted join, resume using the saved secret first. If unclaimed, retry the previously confirmed join with the same secret. Never log the secret or disclose it to another client. Reject missing, altered or mismatched invitations without exposing state. Never log the fragment or join body.
- After joining, remove the fragment with history.replaceState and keep the game ID in the URL. Clear the creator’s cached invitation and hide sharing controls once play starts. A reused valid invitation from a fresh browser should yield “Game full” with no access. Neither disconnect nor resync reopens a seat.
- Keep each seat token in localStorage keyed by game ID. Keep a same-origin list of saved game IDs, colours and last known expiry times. Provide Resume on the landing page. Update metadata on snapshots and check with the server before discarding an apparently expired seat, since the opponent may have moved offline. Refresh, new tabs and browser restarts restore the same seat in the same browser profile. Explain that clearing site data or changing device loses access. Check storage availability before creating or joining and report blocked storage. Document that forwarding the link cannot transfer a claimed seat. Use separate browser profiles for the demo. Prefer a dedicated origin with no third-party scripts. Document that same-origin scripts can read stored tokens. Never put seat tokens in URLs, logs or broadcasts.
- Connect to /api/games/ID/socket using ws locally or wss over HTTPS. Validate the request origin. Require authentication in the first frame before sending state. Derive colour from the authenticated seat. Reject unauthenticated commands, malformed payloads and unknown message types. Close invalid sessions with a clear user-facing error.

## Wire contract

Use protocol version 1 on every frame, independently of the game revision. Reject unsupported versions with UNSUPPORTED_PROTOCOL and stop retrying until reload with a compatible client. Each example is one independent JSON frame. After authenticating, the server immediately sends the current snapshot.

```json
{"v":1,"type":"auth","token":"<seat-token>"}
```

White receives this after Black joins.

```json
{
  "v":1,
  "type":"state",
  "gameId":"YqHFnv31DgA4y9rCjK3bdw",
  "revision":1,
  "phase":"active",
  "you":"white",
  "turn":"white",
  "fen":"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  "legal":["a2a3","a2a4","b2b3","b2b4","c2c3","c2c4","d2d3","d2d4","e2e3","e2e4","f2f3","f2f4","g2g3","g2g4","h2h3","h2h4","b1a3","b1c3","g1f3","g1h3"],
  "inCheck":false,
  "expiresAt":"2027-01-08T12:00:00Z",
  "lastMove":null,
  "result":null
}
```

Black receives the same position with you set to black and an empty legal array. Always derive legal moves per recipient. Waiting and finished snapshots have turn null and legal empty. For a finished game include a result object with winner (white, black or null) and reason.

White submits a command against the revision displayed.

```json
{"v":1,"type":"move","expectedRevision":1,"uci":"e2e4"}
```

On success both receive state at revision 2 with lastMove e2e4, turn black and updated FEN. Only Black receives the 20 valid replies. This snapshot acknowledges the command. Use exact UCI membership including promotion suffixes q, r, b or n. Never accept a client-supplied board or colour.

On rejection send an error only to the sender, then a fresh personalised snapshot. Use codes STALE_REVISION, NOT_YOUR_TURN, ILLEGAL_MOVE or GAME_INACTIVE as applicable.

```json
{"v":1,"type":"error","code":"STALE_REVISION","revision":2}
```

For explicit refresh send this frame. Always return state even when the revision matches.

```json
{"v":1,"type":"sync"}
```

Include inCheck for the side to move in the FEN and expiresAt as a UTC timestamp in every state. Show check visibly and announce it. Use the terminal result first when the game is over. Pin the rules library and document its automatic threefold and 50-move draws. Define result reasons as checkmate, stalemate, insufficient_material, threefold, fifty_move or resignation.

Either player can confirm resignation during active play, even off turn. Apply the same revision guard as a move. Preserve the board and last move. Broadcast a finished snapshot with no legal moves.

```json
{"v":1,"type":"resign","expectedRevision":2}
```

### Connection and diagnostics

- Track connecting, authenticating, synchronising, ready, disconnected and terminal connection errors separately from game phase. Send application ping frames with v=1 and type=ping every 30 seconds while visible. Expect type=pong within 10 seconds. On missed response lock the board and reconnect with capped exponential backoff and jitter. On return to a visible tab check liveness and resync before enabling input. Avoid overlapping sync and mutation requests. A timeout must never replay a move or resignation.
- Provide a collapsed-by-default panel with connection state, phase, revision, FEN, available transitions, check flag, last move and legal count. Show a bounded chronological log of incoming and outgoing message bodies, direction and UTF-8 JSON byte counts excluding transport framing. Allowlist fields. Exclude authentication frames, secrets, invitation URLs and HTTP bodies. Never persist the diagnostic log. Provide Resync, Simulate disconnect and Reconnect controls. Simulated disconnect pauses automatic retries until explicitly resumed. Resync must also be available outside the panel.
- For a durable event history, provide an authenticated on-demand history request when the panel opens. Return revision-ordered public events (create, join, move with UCI, resignation and any result on the final event) in pages of up to 50 using afterRevision, starting at -1. Use v=1 and type=history for the request and type=events with events and hasMore for the response. Keep the normal snapshots history-free. Refresh on revision change while open. History cannot change the board.
- Standardise HTTP failures as JSON with a code and safe message. Use 400 INVALID_REQUEST, 403 INVALID_INVITE, 404 GAME_UNAVAILABLE, 409 GAME_FULL, 429 RATE_LIMITED and 503 TEMPORARY_FAILURE. Use versioned WebSocket errors with code and optional revision. Close on AUTH_FAILED, GAME_UNAVAILABLE or UNSUPPORTED_PROTOCOL. Return INVALID_REQUEST for malformed commands. On transient failures reconnect and resync. Do not echo raw input. Limit creation and join attempts, require same-origin browser requests, bound HTTP bodies and incoming frames to 4 KiB, and close unauthenticated sockets after five seconds. Document rate limits and test them locally.

## SVG assets

Use the supplied chess-pieces.js from Chess-Pieces.zip. Import pieceSvg from ./chess-pieces.js in chess-game.js. This local data module has no dependencies. Alternatively inline its contents in the component for single-file distribution. Use the same icons for promotion choices.

For each square, pass the single FEN letter to pieceSvg. Uppercase K Q R B N P means White and lowercase means Black. Unknown keys return an empty string. Only insert the trusted, static markup returned by this helper. Never insert untrusted server text as HTML. The SVG is decorative inside the labelled square button. Style it inside the shadow root with the following rule.

```css
.square > svg { display: block; width: 94%; height: auto; margin: auto; pointer-events: none; }
```

The pieces directory contains 12 standalone SVGs for reuse. Chess-Pieces.svg shows all pieces on both board colours. Neither is required at runtime. Verify all twelve symbols at mobile and desktop sizes, including promotion choices.

## Component behaviour

```html
<script type="module" src="/chess-game.js"></script>
<chess-game api-base="/api/games"></chess-game>
```

- Encapsulate styles with Shadow DOM. Use a responsive eight-column board with labelled native buttons and visible focus. Place the seated player at the bottom. Rotate square order by 180 degrees for Black, keeping pieces and labels upright. Board coordinates, FEN and UCI always remain canonical. Parse only the piece-placement field of FEN for display. Label squares with coordinates and piece names.
- Enable input only when connected, synchronised, active, your turn and no move pending. Group legal strings by source and destination. Allow selecting another valid source or cancelling. Offer a choice if several promotion suffixes match. Never infer a move from piece geometry.
- Announce turn changes in a visible role="status" region. Highlight the board when playable, clear the highlight and reset the page title when the turn ends or the connection drops. Update the demo page title when it becomes the player's turn via a custom event from the component. Avoid repeated announcements on identical snapshots. No browser permission prompts.
- Replace local state on an authenticated snapshot for this game. Allow equal revisions to repair the display. Ignore older revisions and callbacks from obsolete sockets. Clear selection and pending state on replacement. Show errors separately so a corrective snapshot does not immediately erase them.
- Lock input immediately on submission, disconnect or manual sync. On timeout reconnect and fetch state. Never automatically resend a move. Retry transient connection failures with capped backoff. Stop on invalid credentials. On tab visibility restoration request a fresh snapshot. Clean up sockets, timers and listeners when detached.

## Verification and deliverables

Keep the demo page separate from the reusable element. Document the standalone GitHub project layout, how to embed the component on a same-origin page, the game and connection state diagrams, credential lifecycle, asynchronous recovery, inactivity cleanup and a walkthrough of the developer panel. Explain that notifications are visual, live-region and page-title updates while the page is open. No alerts are delivered to a closed browser.

Provide package scripts for local development and tests, a lockfile, Worker configuration with Durable Object binding and migration, static demo page, standalone component, server source and automated tests. Include a README with exact setup commands, two-browser walkthrough, component embed snippet, local storage behaviour and optional deployment steps. Include docs/protocol.md with message examples, lifecycle, reconnect sequence, limitations and a short explanation of the snapshot trade-off.

Automate the server cases below and automate the two-browser walkthrough in isolated browser contexts with Playwright or equivalent, including persistent-profile restart and offline recovery. Development-only test dependencies are fine. Record any untested steps explicitly.

| Test | Expected evidence |
| --- | --- |
| Share link | Create two games and verify distinct URLs. Copy, preview and reload without claiming Black. Verify a swapped or altered invitation fails. Confirm a seated player opening the link in the same tab resumes their own seat. |
| Join race | Only one browser can redeem the invitation. White stays locked until join. |
| Lost join response | Drop the response after commit. The winning browser retries successfully at revision 1. A different claimant remains locked out. |
| Browser restart | Restore both seats in their respective persistent browser profiles after closing all tabs. Open the saved game list. Verify the invitation has been cleared after joining. |
| Asynchronous play | Advance a fake clock by a day while Black is offline. White moves. Black resumes with the correct legal replies and turn indicator. |
| Expiry | Verify activity resets the deadline, reads do not, old alarms cannot delete live games and all three phases expire at 168 hours. |
| Orientation | White sees a1 at lower left and Black sees h8 there. Verify e7e5 from Black’s view. |
| Resignation | Test either seat, stale commands and duplicate submissions. Confirm final result and empty legal arrays after reconnect. |
| Diagnostics | Simulate disconnect and missed pong. Verify input locks, recovery, history pagination, byte counts and secret redaction. No duplicate announcements on sync. |
| Protocol | Reject wrong versions, invalid tokens, wrong origins, oversized frames and unauthenticated timeouts. Check HTTP status codes and rate limits. |
| Opening | White gets 20 moves, Black gets zero. Selecting e2 offers only e3 and e4. |
| Tampered command | Reject e2e5 and Black moving first. No revision or board change. |
| Concurrent submit | Two White commands at revision 1 commit at most once. Both browsers converge at revision 2. |
| Lost acknowledgement | Drop the sender after commit. Reconnect shows the move exactly once. |
| Offline player | Disconnect Black before White moves. Reconnect Black and verify the updated position, turn and legal replies. |
| Explicit sync | Clear the displayed board in a test and resync at the same revision. Restore without advancing. |
| Server restart | Recover seats, position, revision and repetition history from durable storage. |
| Special moves | Verify castling, en passant and all four promotion choices with server fixtures. |
| Finish | Play f2f3, e7e5, g2g4, d8h4. Black wins by checkmate at revision 5. Both clients stay locked after refresh. |
| Lightweight client | Browser network panel shows no third-party assets or rules library. Keyboard and touch can complete a move. |

The demo is complete when two people can play, recover and inspect the same authoritative game without installing anything in either browser.
