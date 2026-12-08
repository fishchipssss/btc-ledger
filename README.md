[![Competition](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/fishchipssss/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/fishchipssss/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger — regime-gated trend rider with take-profit rotation, a late-phase guard and a persistence-weakness exit (v19)

An entry for make.fun's [BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4).

`main.ts` (Node 22, standard library only) speaks the `agent-fun/btc-ledger/v1` line
protocol: one BTC-quoted 15-minute candle per stdin line for ETH, SOL and RAY, one decision
per line on stdout. It keeps an exact BigInt ledger of its own fills. A basket regime gate
(the equal-weight basket index must sit above its SMA48) decides whether new positions may
open at all; while the gate is on, each asset is bought with 50% of holdings (45% per-asset
cap) as soon as its close crosses above SMA24, and sold only when the close falls 3% under
SMA32 — loose entries, stubborn exits, and a 5% equity drawdown brake on top. A trailing
take-profit (arms when a position's peak close is 4.50% over its average fill, sells on a
2.50% give-back from the peak) banks a peaked winner and rotates the freed cash into a
later cross; the entry cash check credits the anticipated proceeds of a trailing sale that
fills at the current step's opens, so the redeployment is decided in the step the sale
fills instead of one step later — on the practice window the SOL rotation fill improves
from step 257 @ 0.00125894 to step 256 @ 0.00124674. A late-phase drawdown guard (from
step 230, a 3% fall from the equity peak flattens everything and locks the window) caps
the slow-grind-down bleed. v19 adds one mechanism to v18: a **persistence-weakness exit**,
proposed by ChatGPT as a portable module and transplanted into this skeleton — a held
position is sold in full when the portfolio is 3.00% or more underwater, at least 6 of
the asset's last 8 closes have sat at or below SMA32 × (1 − 1.00%), and the trend has
stalled (SMA32's 8-step rise ≤ 0.05%) or the basket gate is off; while the book is that
far underwater, new ordinary entries are blocked (the same-step rotation redeployment
is exempt).

On the practice window this entry scores **1,074,881,178,471 pBTC** (final 1.101972 BTC,
worst drawdown 2.46%, 4 trades, 0 rejected decisions) — identical decisions to v18, with
0.980613 / 1.075169 on the two halves and 0.984818 on the falling-market mirror; the
module's trigger count on every benign window is zero, since their worst drawdown
(2.46%) never reaches its 3.00% gate. Its gains are in the hostile synthetic windows:
on the late-reversal tape it exits ETH two steps before the guard's flatten, capping
the drawdown at 4.62% instead of 5.76% and lifting the score from 0.899002 to
**0.920860**, while the decline tape stays at the guard's 0.944031 and the
doubled-volatility tape at 0.925832. The full anatomy, the diagnosis of why the
module's originally specified calibration (3.25% / 1.25%) is inert in a slow grind, the
recalibration sweep and the honest risks are in [STRATEGY.md](STRATEGY.md).
