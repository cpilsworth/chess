# Correspondence

Two people, one shared chess game. The server decides which moves are legal. A native Web Component displays the position and only enables the choices the server sends. No client libraries, accounts, bots or clocks.

## Play locally

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run dev -- -- --ip 127.0.0.1 --port 8787
```

1. Open [the demo](http://127.0.0.1:8787/) and select **Create game**. White waits for an opponent.
2. Copy the game link into a different browser profile or private window on the same machine. A second tab in the same profile resumes White. Select **Join as Black**. For another device use an HTTPS deployment reachable by both players.
3. Select e2 and then e4. Only e3 and e4 should be marked. Black sees the board from the opposite direction. The current player gets a highlighted board, status announcement and page title. Closing the page stops notifications.
4. Open **Developer panel** as Black. Simulate disconnect before a White move, then reconnect. Compare the revision, FEN, event history and JSON byte counts. **Resync** requests a fresh snapshot even when the revision matches.
5. Return to **My games** in the original browser to resume a seat. **Resign** ends the game after confirmation.

A link preview cannot take the empty seat. Anyone with the unused invitation can claim it. Each seat belongs to its browser profile on that origin. Clearing site data or losing that profile loses access. The invite cannot restore a claimed seat. After seven days without creation, first join, a move or resignation, the game expires. Reopening it does not extend its lifetime.

## Upgrading existing games

Deploy the Worker and browser assets together. Reload the game in the original browser profile. On first successful connection, the old seat token authorises one key registration. The server replaces the stored token hash and the browser removes the old token after receiving state. Until migration, anyone holding that old credential could register first. Refresh old clients before playing or opening the debugger.

Private keys remain in the browser’s IndexedDB database `correspondence-keys` in the `seats` store. The game list, public key reference and any pending invitation remain in localStorage. Clearing either store can permanently lose a seat. There is no cross-device recovery. Server expiry does not remotely clear browser data.

## Embed

Serve the files in public together and route /api/games on the same origin to the Worker. One element owns the page's game query parameter and invitation fragment. Use an origin you control. Use HTTPS or localhost. Each seat uses its own non-extractable Web Crypto signing key stored in IndexedDB. Copying localStorage alone cannot resume a signed seat. Code running on the same origin can still ask the browser to sign. This does not provide hardware binding or protect against malicious same-origin scripts.

```html
<script type="module" src="/chess-game.js"></script>
<chess-game api-base="/api/games"></chess-game>
```

The component imports keys.js, view.js and chess-pieces.js. The demo uses demo.js to turn the element's boolean turnchange event into a tab title. The SVG module contains all twelve pieces. No game logic is required in the host.

## Test and deploy

```sh
npm test
npx playwright install chromium
npm run test:e2e
```

Playwright starts the Cloudflare CLI (cf) development server automatically. Stop any unrelated server on 8787 first. Set CHROMIUM_PATH for a compatible preinstalled executable. Tests use local Durable Objects and leave test games under .cloudflare/state. The browser suite uses separate contexts, a restarted persistent profile, touch and keyboard input, and direct protocol checks.

For an optional Cloudflare deployment, review the Worker name and bindings in cloudflare.config.ts, then use an account with Workers and SQLite Durable Objects enabled.

```sh
npx cf auth login
npm run build
npm run deploy -- --dry-run
npm run deploy
```

Only the final command publishes the Worker. The project pins cf 1.2.0 and uses Wrangler 4.176.0 as its underlying bundler via wrangler.config.ts; no new browser dependencies are introduced. The existing SQLite Game namespace is declared in cloudflare.config.ts using an exports lifecycle entry instead of the v1 migration tag. Keep that class, storage type, Worker name and GAMES binding unchanged to retain games. Do not deploy the legacy migrations configuration after switching to exports.

GitHub Actions (.github/workflows/cloudflare.yml) runs unit and browser tests, then a cf deployment dry run. A successful push to main (or manual dispatch on main) deploys via cf using CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Pull requests do not deploy. See [pipeline runs](https://github.com/cpilsworth/chess/actions).

 Share the resulting HTTPS address. The Worker uses ordinary WebSockets so connected games can consume Durable Object duration. This is a small demonstrator. Review quotas, origin isolation, abuse controls and logging before wider use.

See [protocol and lifecycle](docs/protocol.md) and the [current implementation brief](docs/Chess-Codex-Brief.md).

## How it works presentation

Select **How it works →** on the game page or open [the local walkthrough](http://127.0.0.1:8787/how-it-works.html) while the local development server is running. The presentation opens in its own tab. Use Play, the arrow keys or the step bar. On step 8, expand the inspector to compare the offline browser’s revision with the server’s. Advance once to see both positions converge.

With the game ID blank, the presentation reads only static assets. It illustrates a sample game without sending moves or accessing browser credentials. Run `node scripts/walkthrough.js` after changes to the server snapshot format to regenerate public/example.json from src/game.js. The fixture contains public events and example player views only.

## Formal verification

The [TLA+ models and reproducible TLC checks](formal/README.md) cover a bounded game and two independently connected browsers. After installing the pinned Java tools, run `npm run verify:formal`. This also compares the JavaScript reducer with TLC and checks that four deliberately broken models fail. See the [results and limitations](formal/VerificationResults.md).

For a real match, choose **Copy game ID** in the game controls, paste the full 22-character ID into **How it works** and select **Load replay**. You can also share `/how-it-works.html?game=ID`. Anyone with that ID can view the moves up to the time of loading. Only seat holders can play. Use the slider to inspect a revision, reload for newer moves, or select **Use example** to return to the illustrated walkthrough. The replay reconstructs positions and legal moves from accepted events. It cannot reproduce historical disconnections or rejected requests.

## Time travel debugger

Open **Developer panel → Time travel debugger** in a game where you hold a seat. Both players can inspect the same private timeline. A game ID alone still gives access only to public move replay.

1. In Black's developer panel, simulate a disconnect before White moves. Make the move as White, then reconnect Black and select **Resync**.
2. Open the debugger. It starts at the latest recorded event. Drag the slider, use the arrow keys, select an event or press Play to follow events in sequence. **Latest** jumps to the last loaded row. **Refresh** loads a fresh snapshot.
3. Filter the log by connection, command, rejection or delivery. The slider always spans the full timeline. At a commit, compare the server revision with each seat’s last acknowledgement. Follow the outgoing snapshot and acknowledgement to see Black catch up.
4. Expand the inspector to see the selected diagnostic, server FEN, committed history and reconstructed client views. A move rejection leaves the revision unchanged. Stepping backwards only changes your view.

Each seat shows its most recent acknowledgement across tabs, with the number of authenticated sockets. Acknowledgements are browser reports. They cannot establish exactly what was on a screen. Abrupt shutdowns can leave gaps. Recording begins with the updated Worker and client. Earlier gameplay remains replayable, but earlier connection history cannot be recovered. The latest 1,000 diagnostic rows expire with the game. See [protocol details](docs/protocol.md#private-diagnostics).
