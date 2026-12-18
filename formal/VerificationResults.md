# TLC verification results

Run on 18 December 2026 with TLA+ tools 1.7.4 (TLC 2.19), Java 21 and Node.js 24. The game code at [154825e](https://github.com/cpilsworth/chess/commit/154825eb816d6011dc26f9592e4210ee6ba2a8a3) was unchanged for this run.

| Model | Generated | Distinct | Search depth | Result |
| --- | ---: | ---: | ---: | --- |
| ChessFSM | 2,125 | 26 | 7 | All invariants passed |
| ChessProtocol | 192,215 | 2,876 | 13 | All safety and conditional liveness checks passed |
| ChessCases | 2,125 | 26 | 7 | 888 distinct cases matched JavaScript |

TLC finished with empty queues. Generated counts include repeated states. ChessCases visits the same game graph again to export cases. The 888 comparisons cover all 26 source states, excluding guest inputs and redundant join parameters. The counts are checked by the comparison script to catch incomplete exports.

## Negative controls

The runner changes one rule at a time in a temporary copy. Each variant produced the expected violation.

| Removed safeguard or assumption | TLC finding |
| --- | --- |
| Revision equality | Decisions failed. An otherwise valid command could commit at the wrong revision. |
| Move membership check | Decisions failed. An illegal move could alter the history. |
| Ignore older snapshots | NoRollback failed. A browser could display an earlier revision. |
| Weak fairness of fresh delivery | CatchUp failed. A browser could stay online and behind forever. |

These are exhaustive checks of the configured finite abstractions using TLC fingerprinting. They are not a proof of unrestricted chess, the deployed service, or arbitrary JavaScript inputs. See [scope, assumptions and reproduction](README.md).
