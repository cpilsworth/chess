import { pieceSvg } from "./chess-pieces.js";
export const view = `
<style>
:host{display:block;color:#18392f;font:16px/1.5 system-ui,sans-serif;--pine:#154f40;--line:#ccd2c8}
*{box-sizing:border-box}
header,.row,footer{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header,footer{justify-content:space-between}
header{padding-bottom:18px;margin-bottom:28px;border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:8px;font: bold 26px Georgia,serif;letter-spacing:-1px}
.brand svg{width:38px;height:38px}
small,footer,b{font:600 11px/1.4 monospace;letter-spacing:.12em;text-transform:uppercase}
.layout{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(300px,1fr);align-items:center;gap:clamp(30px,5vw,74px)}
.board{width:100%;max-width:max(430px,calc(100svh - 222px));justify-self:center;display:grid;grid-template:repeat(8,minmax(0,1fr)) / repeat(8,minmax(0,1fr));aspect-ratio:1;border-radius:7px;overflow:hidden;box-shadow:0 10px 32px #1e342815;outline:1px solid #0002}
.turn{outline:4px solid #ce902c;outline-offset:4px}
button,input{font:inherit;color:inherit;border-radius:7px;border:1px solid var(--line);padding:10px 14px;background:transparent;min-width:0;max-width:100%}
button{cursor:pointer;font-weight:600;font-size:14px}
button:disabled{cursor:default}
button:hover:enabled{background:#dce7dd}
button:focus-visible,summary:focus-visible{outline:3px solid #bf571b;outline-offset:2px}
button.primary{background:var(--pine);color:white;padding:13px 24px;font-size:16px}
button.primary:hover:enabled{background:#276c59}
button.square{border:none;position:relative;display:grid;place-items:center;padding:0;border-radius:0;background:#f2e6cd;min-height:0}
button.dark{background:#719388}
.square svg{position:absolute;inset:5%;width:90%;height:90%;pointer-events:none}
.square:focus-visible{outline-offset:-4px;z-index:2}
.square:enabled:hover,.square.selected{background:#f7ca71}
.last{box-shadow:inset 0 0 0 4px #f9cb62b0}
.target:after{content:'';position:absolute;width:28%;aspect-ratio:1;border-radius:50%;background:#174836aa}
.capture:after{width:82%;background:none;border:4px solid #e89d26}
.square span{position:absolute;font: bold clamp(8px,1vw,12px) monospace;bottom:2px;right:3px}
.square .rank{bottom:auto;right:auto;top:2px;left:3px}
.dark span{color:#fff}
h1{font:normal clamp(34px,4.4vw,60px)/1.04 Georgia,serif;letter-spacing:-.045em;margin:16px 0}
p{color:#51665e;margin:0 0 22px}
aside{min-width:0;overflow-wrap:anywhere}
input{width:100%;font:13px monospace;background:white;margin-bottom:10px}
#saved button{width:100%;margin-top:8px;text-align:left}
#saved{max-height:200px;overflow:auto}
#err{color:#9d3422;margin-top:10px}
#choice button{width:22%;padding:0}
#choice svg{width:100%;height:auto}
footer,details{border-top:1px solid var(--line);margin-top:26px;padding-top:16px}
summary{cursor:pointer;font-weight:600}
pre{background:#17392f;color:#e0eae2;padding:16px;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:310px;overflow:auto;font:13px/1.6 monospace}
[hidden]{display:none!important}
@media(max-width:720px){.layout{display:flex;flex-direction:column;gap:20px;align-items:stretch}header{margin-bottom:18px;padding-bottom:12px}.brand{font-size:22px}h1{margin:6px 0 10px}p{margin-bottom:12px}.row{gap:6px}}
</style>
<header><div class="brand">${pieceSvg("n")} Correspondence</div><div class="row"><small id="link">Two-player chess</small><slot name="guide"></slot></div></header>
<div class="layout">
<div class="board" role="group" aria-label="Chessboard"></div>
<aside>
<small id="seat">01 / New game</small>
<div role="status" aria-atomic="true"><h1>Chess for two.</h1><p>Start a game and send a friend the link. Take turns at your own pace.</p></div>
<div id="home"><button class="primary" id="create">Create game</button><div id="saved"></div></div>
<button class="primary" hidden id="join">Join as Black</button>
<div hidden id="invite"><input readonly aria-label="Game link"><div class="row"><button class="primary" id="copy">Copy game link</button><button id="share">Share</button></div></div>
<div id="choice" class="row"></div>
<div id="tools" hidden class="row"><button id="sync">Resync</button><button id="resign">Resign</button><button id="copy-id">Copy game ID</button><small id="game-id" style="text-transform:none;letter-spacing:normal;user-select:all"></small></div>
<div id="err" role="alert"></div>
</aside></div>
<footer><span id="meta">Standard chess · No clocks</span><a href="?" style="color:inherit">My games</a></footer>
<details hidden><summary>Developer panel</summary><p id="info"></p><button id="toggle">Simulate disconnect</button><p><a id="debug" target="_blank" rel="noopener" style="color:inherit">Time travel debugger →</a></p><h3>Game history</h3><pre id="history"></pre><h3>Messages · newest first</h3><pre id="log"></pre></details>`;
