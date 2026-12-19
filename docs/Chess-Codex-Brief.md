# Correspondence · Chess implementation brief

**Implemented baseline · 19 December 2026**

[cpilsworth/chess](https://github.com/cpilsworth/chess) · [Runtime revision 26b2ae8](https://github.com/cpilsworth/chess/tree/26b2ae81aec73b001b5a0988779513384a853a97)

Use this brief to maintain the working two-player demonstration. The central question is how two independent browsers can agree on a game while the server alone decides which moves are valid. Preserve the lightweight browser, inspectable protocol and ability to recover after either player goes offline.

## Try the system

1. White selects **Create game** and sends the full invitation link to a friend. Black opens it in a separate browser profile and explicitly selects **Join as Black**. Link previews cannot claim a seat.
2. Select e2. Only e3 and e4 are available destinations. Move to e4. White waits while Black’s board, status and tab title indicate the turn. Each player sees their own colour at the bottom.
3. Use **Developer panel → Simulate disconnect**, move in the other browser and reconnect. Compare the revisions. **Resync** repairs the display without advancing play.
4. Close a tab and return to **My games** on the same origin in the same profile. Either player may move while the other is offline. Notifications require an open page.
5. Try **How it works** with no ID, with a copied game ID, then use **Developer panel → Time travel debugger** from a seated browser. Each mode has different access and evidence.

## State ownership

| Location | Contents | Responsibility |
| --- | --- | --- |
| Worker · src/worker.js | Static assets, same-origin API and game routing | Route each random game ID to one Durable Object |
| Durable Object · SQLite game row | Seat public keys, invitation hash, ordered events, phase, result, expiry | Serialise changes and commit before broadcasting |
| Server · src/game.js | Position reconstructed from accepted moves using chess.js 1.4.0 | Validate commands, adjudicate outcomes and produce seat-specific views |
| SQLite diagnostics table | Latest 1,000 timestamped diagnostic events | Explain connections and delivery independently of game revisions |
| Browser IndexedDB | Non-extractable private CryptoKey per seat | Sign fresh challenges for play and private diagnostics |
| Browser localStorage | Game ID in the record key, colour, public key reference, expiry, pending invitation or join metadata | Resume the right game and locate the signing key |
| Component memory | Last snapshot, selection, connection status and bounded message log | Render the board and handle interaction |

The server rebuilds the chess engine from the move sequence to preserve repetition history. FEN describes the current position but does not encode prior repetitions. A browser can alter its own display. It cannot submit an authoritative board, turn, legal list or result.

## Lifecycle and invariants

| Action | Effect on the game |
| --- | --- |
| Create | Waiting at revision 0. White owns the first seat. |
| First valid Black claim | Active at revision 1. White moves first. |
| Accepted move | Append one event and advance one revision. Pass the turn or finish. |
| Resignation | Either seated player can resign during active play at the current revision. The opponent wins. |
| Rejected command, repeated winning claim, sync, acknowledgement, reconnect or diagnostic read | Preserve game revision and history. Diagnostics may advance independently. |
| Finished | No further moves. Both legal lists are empty. |
| Seven days since the last accepted game change | The object enforces expiry on access and schedules storage cleanup. Reading or reconnecting does not extend the deadline. |

Revision equals the number of game events minus one. The diagnostic sequence number and snapshot delivery identifier are separate from this revision. An expired game cannot be recovered from the public ID.

The game supports check, mate, stalemate, castling, en passant and all four promotion choices. The server automatically adjudicates insufficient material, threefold repetition and the 50-move rule. Tournament draw claims, draw offers, clocks, undo, rematches, accounts, computer opponents and background push are outside the current demo.

## Seat registration and authentication

**The invitation claims a seat. The game ID grants move replay. The signing key authenticates the player.**

- Generate a fresh ECDSA P-256 key pair with Web Crypto and extractable set to false. Store the private CryptoKey by structured clone in IndexedDB database `correspondence-keys`, object store `seats`. Index it by the standard-base64 raw uncompressed public point. Only the public key is exported.
- POST `/api/games` with White’s public key in `key`. The response contains `gameId` and `invite`. The server generates 16 random bytes for the ID and 32 for the invitation, encoded as unpadded base64url.
- Share `/?game=ID#invite=INVITE`. Anyone with an unused link can take Black. POST `/api/games/ID/join` with `invite` and Black’s public `key`. Store the pending key reference before submission. Retrying the same claim after a lost reply is idempotent. A competing claimant receives GAME_FULL. Clear the invitation after joining.
- Keep seat metadata under `correspondence:ID`. Copying this record alone cannot resume an upgraded seat. A second tab on the same profile can share the key. Clearing either store, switching origin or losing the profile can permanently lose access. Server expiry cannot remotely erase browser data.
- Serve over HTTPS or localhost. Same-origin scripts can request signatures with a stored key. Non-extractability does not establish hardware binding or protect against malicious code running on the origin.

### Signed WebSocket handshake

Connect to `/api/games/ID/socket` using WSS in deployment. Complete the handshake within five seconds. The following frames are ordered examples. Angle-bracket values are placeholders.

```json
{"v":1,"type":"hello"}
{"v":1,"type":"challenge","nonce":"<fresh 32-byte server nonce>"}
{"v":1,"type":"auth","seat":"white","purpose":"play","key":"<public key>","signature":"<signature>"}
```

Sign the UTF-8 encoding of `JSON.stringify(["chess-v1", gameId, seat, purpose, nonce])` with ECDSA and SHA-256. Encode the raw signature in standard base64. The server consumes the socket-specific challenge on the first attempt, verifies the signature and checks the registered seat key. Reconnecting requires a new challenge. A diagnostics signature cannot authorise play.

**Existing games.** Deploy the Worker and browser assets together. Reload the original browser profile. A legacy token can authorise one upgrade during signed play authentication. The server replaces its digest with the public key without changing game history, revision or expiry. The browser removes the token after receiving authenticated state. Until upgrade, another holder of the old credential could register first. New seats receive no bearer token. Diagnostics cannot initiate migration.

## Move and recovery protocol

The browser sends a UCI move against the revision on screen. The Worker derives the player from the socket, checks the phase, revision, turn and exact legal move membership, then saves and broadcasts. Promotion requires a q, r, b or n suffix. The following example starts after Black joins.

```json
{"v":1,"type":"move","expectedRevision":1,"uci":"e2e4"}
```

White receives this example state. The delivery number and date are illustrative.

```json
{"v":1,"type":"state","gameId":"YqHFnv31DgA4y9rCjK3bdw","revision":2,"phase":"active","you":"white","turn":"black","fen":"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1","legal":[],"inCheck":false,"lastMove":"e2e4","result":null,"expiresAt":"2026-12-25T12:00:00.000Z","delivery":18}
```

Black receives the same position and revision with Black’s own delivery number and 20 legal replies. Only the player to move receives legal moves. The component applies the snapshot and reports its delivery. Other independent commands follow.

```json
{"v":1,"type":"ack","delivery":18,"revision":2}
{"v":1,"type":"sync"}
{"v":1,"type":"history","afterRevision":-1}
{"v":1,"type":"resign","expectedRevision":2}
```

- Rejected commands return an error and corrective state to the sender. Examples include STALE_REVISION, ILLEGAL_MOVE, NOT_YOUR_TURN and GAME_INACTIVE. Two commands at the same revision cannot both advance it.
- Lock the board on submission, disconnect or sync. Ignore older revisions and obsolete socket callbacks. Accept an equal revision to repair the display. After a lost reply, reconnect and request state. Never resend a move automatically.
- Visible clients ping every 30 seconds. A missing pong after 10 seconds triggers reconnection. Requests time out after 12 seconds. Retry transient failures with jittered exponential backoff capped near 15 seconds. Resync on visibility restoration. Stop on invalid credentials.
- History returns up to 50 events per page. The developer panel keeps up to 60 permitted messages in memory and shows UTF-8 payload sizes. The API checks origin and limits inbound frames and bodies to 4 KiB. POSTs share a configured limit of 60 per IP per minute per Cloudflare location.

## Browser implementation

Serve the public directory together on the Worker origin. The page embeds one native element.

```html
<script type="module" src="/chess-game.js"></script>
<chess-game api-base="/api/games"></chess-game>
```

The component imports view.js, chess-pieces.js and keys.js. The demo page supplies a slotted guide link and listens for the boolean turnchange event. No client chess engine, framework, external font or CDN is required.

- Render the piece-placement field of FEN into 64 labelled buttons inside Shadow DOM. Use eight equal rows and columns independent of piece occupancy. Rotate square order for Black and keep SVGs upright.
- Use pieceSvg with a single FEN letter. Uppercase means White. Only insert trusted static SVG markup. Labels belong to the buttons. The handoff ZIP also contains standalone SVGs and a preview sheet.
- Filter the supplied legal strings by source and destination. Offer promotion choices when several strings share a destination. Support keyboard and touch. Announce turns and check using the visible status region, board highlight and tab title.

## Replay and time travel

| Mode | Entry and access | Evidence |
| --- | --- | --- |
| Guided example | /how-it-works.html with no ID | Eleven illustrated steps from public/example.json. Offline behaviour is illustrative. |
| Public replay | Copy game ID, then Load replay, or /how-it-works.html?game=ID | Anyone with the full 22-character ID can read the accepted events and reconstructed views of an unexpired game. |
| Private debugger | Developer panel → Time travel debugger, or the replay URL with &debug=1 | A registered player signs a separate challenge with purpose diagnostics. The socket returns one timeline and frame set, then closes. |

Public replay posts an empty object to `/api/games/ID/replay`. It grants no seat. Refresh to see newer moves. It excludes diagnostics, credentials, invitations and historical expiry times. The previous HTTP diagnostics route rejects bearer authentication.

The private debugger records connect, disconnect, request, reject, commit, sync, send and ack. Commit records share the game transaction. Each timestamped row includes the server revision, socket counts and last acknowledged revision per seat. Use the slider, event filters, step controls and inspector to compare both browser views with the server. Latest selects the last loaded row. Refresh fetches a new timeline. Scrubbing never rewinds the actual game.

An acknowledgement is a client report. Only a matching delivery and revision among the socket’s 32 pending deliveries counts. Each seat shows the latest report across its tabs. Missing replies, abrupt shutdowns and activity before instrumentation can leave gaps. The trace excludes authentication material, raw packets, heartbeats and history reads. Retain at most 1,000 diagnostic rows until game expiry.

## Run and verify

Use Node.js 24 and npm in the repository root. Run the development server and test commands separately. The browser suite starts the local Cloudflare CLI (cf) server automatically.

```sh
npm ci
npm run dev -- -- --ip 127.0.0.1 --port 8787
```

```sh
npm test
npx playwright install chromium
npm run test:e2e
npm run build
npm run deploy -- --dry-run
```

The runtime baseline passed nine unit tests and nine browser tests plus a deployment dry run. Coverage includes special moves, seat races, stale commands, browser restart, lost join replies, square geometry, replay privacy, diagnostic retention, blocked key export, copied metadata, signature replay and one-time migration. Refresh the static example with `node scripts/walkthrough.js` after changing the snapshot format. The GitHub Actions verify job runs the unit and browser suites and a cf dry run; successful pushes to main and manual dispatches on main deploy using repository secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Pull requests verify only.

Deployment uses pinned cf 1.2.0 with Wrangler 4.176.0 as its bundler. cloudflare.config.ts declares two-player-chess, the compatibility date, API-first static asset paths, the existing GAMES -> Game binding and the LIMIT rate limit (60 per minute). The Game class uses the declarative SQLite exports lifecycle instead of legacy migrations. wrangler.config.ts describes the asset directory. Preserve the existing class and Worker names and SQLite backend; deploying the old migrations configuration again is unsupported after the exports transition. No gameplay, browser or FSM code changes are required. Production URL: https://two-player-chess.cpilsworth.workers.dev/.

### Formal verification boundary

Run `npm run verify:formal` after installing Java 21 and the pinned TLA+ tools described in formal/README.md. The recorded TLC run covered 26 distinct game states and 2,876 protocol states across two four-ply lines. ChessCases exported 888 reducer comparisons. The negative controls remove revision checks, move validation, rollback prevention and fair delivery in temporary copies.

These results apply to the bounded game and snapshot models. Eventual catch-up assumes fair delivery to a persistently connected client. The models assume authentication and atomic persistence. They do not verify signing, IndexedDB, migration, diagnostics, expiry, unrestricted chess or the deployed service. The recorded results predate the signing-key change.

## Reference documents

- [Setup and usage](https://github.com/cpilsworth/chess/blob/main/README.md)
- [Wire protocol and diagrams](https://github.com/cpilsworth/chess/blob/main/docs/protocol.md)
- [Formal model assumptions](https://github.com/cpilsworth/chess/blob/main/formal/README.md)
- [Recorded verification results](https://github.com/cpilsworth/chess/blob/main/formal/VerificationResults.md)
