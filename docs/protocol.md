# Protocol v1

Each game ID selects one Durable Object. Its SQLite row holds the ordered events, registered public keys, invitation hash, phase, result and expiry. The rules engine replays UCI moves from the start, preserving repetition history. Every accepted mutation commits before broadcast. Each socket sees its own legal list. Messages use JSON and the server rejects incoming bodies or frames over 4096 bytes.

```mermaid
stateDiagram-v2
  [*] --> Waiting: Create at revision 0
  Waiting --> White: Join at revision 1
  White --> Black: Legal move
  Black --> White: Legal move
  White --> Finished: Terminal move or resignation
  Black --> Finished: Terminal move or resignation
  Waiting --> Expired: Idle 7 days
  White --> Expired: Idle 7 days
  Black --> Expired: Idle 7 days
  Finished --> Expired: Idle 7 days
```

### Seat acquisition

Generate a fresh Web Crypto ECDSA P-256 key pair per seat with extractable=false. Persist the private CryptoKey in IndexedDB using structured cloning. Export only the raw uncompressed public point, encoded in standard base64. POST /api/games with key returns gameId and invite. The game ID uses 16 random bytes and the invitation uses 32, both unpadded base64url. Share only ?game=ID#invite=INVITE. POST /api/games/ID/join sends invite and Black's key. A pending join persists its key reference before posting so the browser can retry after a lost reply. A different valid claimant gets GAME_FULL.

Previously registered token hashes are eligible for a one-time upgrade during signed play authentication. The browser persists the new key before submitting the legacy token. The Worker checks the signature and token digest under the object input gate, then replaces the digest without adding an event, moving the deadline or incrementing the game revision. A later connection requires the registered key. The browser discards the legacy token after the first authenticated snapshot. Private diagnostics cannot trigger migration.

Same-origin POSTs share a configured limit of 60 per IP per minute at each Cloudflare location. HTTP failures carry code and message. Statuses include 400 invalid input, 403 invalid origin or invite, 404 unavailable game, 409 full, 429 limit and 503 temporary failure.

### One browser session

```mermaid
stateDiagram-v2
  [*] --> Connecting
  Connecting --> Authenticating: Socket open
  Authenticating --> Ready: Snapshot
  Ready --> Locked: Move, resign or sync
  Locked --> Ready: Snapshot
  Ready --> Offline: Lost connection
  Locked --> Offline: Timeout
  Offline --> Connecting: Retry
  Authenticating --> Stopped: Invalid seat or expired game
```

Connect to /api/games/ID/socket over WSS in deployment. Complete authentication within five seconds. The client sends hello. The server sends a fresh 32-byte random nonce bound to that socket. The browser signs UTF-8 JSON.stringify(["chess-v1",gameId,seat,purpose,nonce]) using ECDSA with SHA-256. Encode the raw signature in standard base64. The server consumes the challenge on the first attempt and verifies the signature and seat binding. Passwordless authentication applies at connection time. Reconnects always require a new signature.

```json
{"v":1,"type":"hello"}
{"v":1,"type":"challenge","nonce":"<server nonce>"}
{"v":1,"type":"auth","purpose":"play","seat":"white","key":"<public point>","signature":"<signature>"}
{"v":1,"type":"move","expectedRevision":1,"uci":"e2e4"}
{"v":1,"type":"sync"}
{"v":1,"type":"history","afterRevision":-1}
{"v":1,"type":"resign","expectedRevision":2}
```

After e2e4 White receives a snapshot like this one.

```json
{"v":1,"type":"state","gameId":"YqHFnv31DgA4y9rCjK3bdw","revision":2,"phase":"active","you":"white","turn":"black","fen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1","legal":[],"lastMove":"e2e4","inCheck":false,"result":null,"expiresAt":"2027-01-08T12:00:00.000Z"}
```

Black receives the same revision with you set to black and 20 legal replies. Promotions append q, r, b or n. Waiting and finished snapshots have null turn and no moves. Results contain winner (white, black or null) and reason. chess.js adjudicates threefold repetition and the 50-move rule automatically here. Tournament claims, draw agreements and takebacks are outside this demo.

Any stale revision, wrong turn, illegal move or inactive game returns an error with code and current revision followed by a corrective snapshot. Unknown versions and bad authentication close the socket. The history response uses type events, events and hasMore, up to 50 public events per page. Event history is for inspection only. The diagnostic log holds the latest 60 permitted frames in memory. Sizes exclude WebSocket transport overhead.

### Recovery

```mermaid
sequenceDiagram
  participant W as White
  participant S as Game
  participant B as Black
  W->>S: Move at revision 1
  S->>S: Commit revision 2
  S-->>B: State with legal replies
  W-xS: Connection lost before acknowledgement
  W->>S: Reconnect and authenticate
  S-->>W: State at revision 2
```

The browser never automatically resends moves. Complete snapshots avoid delta gaps and local rule evaluation. Ignore older revisions, accept equal ones for repair. Visible clients ping every 30 seconds and reconnect if pong is missing for 10 seconds. Requests time out after 12 seconds. Reconnect uses jittered exponential backoff capped near 15 seconds. Returning to the tab requests sync. Neither socket state nor reads advance the game. An alarm checks the latest deadline before clearing expired storage.

### Read-only replay

The guide posts an empty JSON object to /api/games/ID/replay on the same origin. This read shares the POST rate limit. A valid ID grants read access, including for an ongoing match, without granting a seat. The response is uncached and contains a frames array. Each entry holds one public event and reconstructed white and black snapshots. Black is null before joining. Historical expiry times, rejected commands, connection history, credential hashes and invitations are omitted. The server does not change the revision, claim a seat or reset expiry. Missing and expired games return the same 404 GAME_UNAVAILABLE. The presentation fetches a point-in-time replay and opens no game socket.

### Private diagnostics

The debugger opens /how-it-works.html?game=ID&debug=1. The URL contains no seat secret. The page opens a separate socket using the signed challenge above with purpose diagnostics. After verification the Worker sends one diagnostics frame containing replay frames and timeline, then closes the socket without registering a player connection. The old HTTP diagnostics endpoint rejects bearer tokens. Neither the public replay endpoint nor the game history socket response includes this trace.

The Durable Object appends rows to a separate SQLite diagnostics table. The sequence number orders events when UTC timestamps coincide. The game revision identifies the corresponding committed position. The commit row is written in the same transaction as the game. Other diagnostics never increment game revision or extend expiry. The latest 1,000 rows are retained. Every row records socket counts and the latest reported revision for each seat, so a trimmed prefix is unnecessary for inspection.

| Row | Meaning |
| --- | --- |
| connect / disconnect | Authenticated socket opened or observed closing, identified by a short random label |
| request / reject | Move or resignation attempt and, on failure, the error code. Only recognised commands, safe integer revisions and UCI-shaped moves are retained |
| commit | Create, join, move or resignation persisted |
| sync | Explicit or visibility-triggered snapshot request |
| send | Snapshot queued for authentication, broadcast, correction or sync |
| ack | Browser reported applying a specific snapshot |

Each outbound state includes a numeric delivery field equal to the send sequence. After rendering, the component responds with a v1 ack carrying delivery and revision. Only a matching pending pair on the same authenticated socket counts. Duplicates, unknown IDs and mismatched revisions are ignored. At most 32 unacknowledged deliveries are tracked per socket. Older clients can still play without acknowledgements. Acknowledgements are advisory and never influence move validation. With multiple tabs the last report wins for that seat, even if another tab has advanced.

The debugger is a point-in-time reconstruction. It omits authentication attempts, credentials, invite secrets, raw packets, heartbeat traffic and history reads. It adds storage writes and small acknowledgement messages. Isolation, retention and acknowledgement handling have separate automated tests. The bounded TLA+ model covers game revisions and snapshot ordering, not this telemetry.
