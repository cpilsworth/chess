#!/bin/sh
# No downloads or state files in the working tree.
set -eu
here=$(CDPATH='' cd -- "$(dirname "$0")" && pwd)
jar=${TLA_JAR:-"$HOME/.cache/tla2tools-1.7.4.jar"}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp "$here"/*.tla "$here"/*.cfg "$tmp/"
case "$jar" in /*) ;; *) jar="$PWD/$jar";; esac
node --input-type=module - "$jar" <<'JS'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const actual=createHash('sha256').update(readFileSync(process.argv[2])).digest('hex')
if(actual!=='936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88')
  throw Error('Expected the official TLA+ 1.7.4 release jar. See formal/README.md.')
JS
cd "$tmp"
tlc(){
 java -Xmx512m -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 1 -fp 0 -seed 1 "$@"
}
tlc ChessFSM
tlc ChessProtocol
tlc -userFile cases.txt ChessCases
node "$here/conformance.mjs" cases.txt
# Negative controls: one change per run, in the temporary copy only.
counterexample(){
  if tlc "$1" > negative.log 2>&1 || ! grep -Fq "$2" negative.log; then
    cat negative.log
    exit 1
  fi
  if [ "${SHOW_TRACES:-0}" = 1 ]; then cat negative.log; fi
  echo "Expected counterexample: $3"
}
sed 's/r # g.rev/ FALSE /' "$here/ChessFSM.tla" > ChessFSM.tla
counterexample ChessFSM 'Invariant Decisions is violated' 'accept stale revisions'
sed '/p = g.turn/s/m \\in Choices(g.board)/TRUE/' "$here/ChessFSM.tla" > ChessFSM.tla
counterexample ChessFSM 'Invariant Decisions is violated' 'accept illegal moves'
cp "$here/ChessFSM.tla" .
sed 's/IF r >= @ THEN r ELSE @/r/' "$here/ChessProtocol.tla" > ChessProtocol.tla
counterexample ChessProtocol 'Action property NoRollback is violated' 'apply a delayed older snapshot'
sed '/^Spec ==/s/vars .*/vars/' "$here/ChessProtocol.tla" > ChessProtocol.tla
counterexample ChessProtocol 'Temporal properties were violated' 'remove fair delivery'
