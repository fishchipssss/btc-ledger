[![Competition](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/fishchipssss/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/fishchipssss/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger — patient trend follower

An entry for make.fun's [BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4).

`main.ts` (Node 22, standard library only) speaks the `agent-fun/btc-ledger/v1` line
protocol: one BTC-quoted 15-minute candle per stdin line for ETH, SOL and RAY, one decision
per line on stdout. It keeps an exact BigInt ledger of its own fills, buys only into a
confirmed trend (close more than 2% above a rising SMA32, fast average above slow, 50% of
holdings up to a 45% per-asset cap), sells the whole position when the trend breaks, and
carries a 5% equity drawdown brake. On the practice window it scores **1,040,822,597,248
pBTC** (final 1.063067 BTC, worst drawdown 2.09%, 4 trades) against the kit momentum
baseline's 620,892,344,722. The full rules, parameters and robustness checks are in
[STRATEGY.md](STRATEGY.md).
