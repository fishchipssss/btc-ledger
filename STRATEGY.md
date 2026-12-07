# Strategy

A patient trend follower for ETH, SOL and RAY against BTC, built around one observation from
the practice window: these 15-minute series spend most of their time chopping sideways in a
±1–2% band, where any eager strategy bleeds the 0.3% fee on repeated round trips (the kit's
momentum baseline trades 440 times and finishes at 0.788 BTC). This bot trades rarely on
purpose: it demands a confirmed, strong trend before it spends anything, sizes in decisively
when one appears, and treats the equity drawdown brake as insurance rather than a signal.

## Decision rules (per asset, on each of its candle lines)

State kept per asset: the last 42 closes, the filled quantity, the pending order, the
quantity-weighted average fill price, and the step of the last sell decision. All money and
quantities are exact BigInt integers in pBTC and 10^-12 units, mirroring the replay's own
arithmetic (fill at the next candle's open, 0.3% fee taken as `floor(x × 9970 / 10000)`,
sell quantities clamped to the position, buys checked against the balance less the spends of
buys still waiting). The bot settles a pending order when the asset's next candle arrives —
filled at that candle's open when it is exactly one step later, rejected when the asset had
no candle at the next step — so its ledger never knowingly sends an order the replay would
reject (0 rejected decisions in 864 on the practice window).

Averages: SMA8 (fast) and SMA32 (slow) over closes, compared without dividing.

**Entry** (all conditions, on the asset's own line):
- the close is more than 2.00% (BAND_BPS = 200) above SMA32 — a hysteresis band, so noise
  around the average never triggers anything;
- SMA8 is above SMA32;
- SMA32 is higher than it was 8 steps ago (the trend itself is rising, not just price);
- no position cap breach: the asset's current value is under 45% of total holdings E;
- at least 8 steps have passed since this asset's last sell decision, and the equity brake's
  cooldown (below) is not running.
Then: buy 50% of E. A second identical decision on a later line can top the position up to
the 45% cap; in practice the first buy nearly reaches it.

**Exit** (any condition):
- the close falls more than 2.00% below SMA32, or SMA8 falls below SMA32 while the close is
  under SMA32 (the trend is broken): sell 100% of E, which the replay clamps to the whole
  position;
- the equity brake (below) is flattening.

**Equity drawdown brake**: after each step, total holdings are marked at the step's closes.
If they fall more than 5.00% under their running peak, the bot sells every position on each
asset's next line and blocks new buys for 16 steps. It stands down once nothing is held.
On the practice window the brake never fired (worst equity drawdown 2.09%); it exists for the
final window, which is a different, unknown tape.

Two mechanisms were tested and deliberately left off, because the practice window punished
them: a per-position stop under the average fill price (the trend exit always fired first)
and an exit on the close crossing under SMA8 (it chopped the bot out of the practice window's
one real rally: score 0.989 instead of 1.041).

## Parameters

MA_FAST 8 · MA_SLOW 32 · BAND_BPS 200 · BUY_PCT 50 · ASSET_CAP_PCT 45 · REENTRY_STEPS 8 ·
SLOPE_LAG 8 · BRAKE_DD_BPS 500 · BRAKE_COOLDOWN 16.

They were chosen in stages on the practice window (hysteresis band first, then sizing, then
the brake), each time ranking candidates by the *worse* of the two half-window scores rather
than the full-window score, to avoid fitting one tape. The band dominates: at 50 bps the same
bot scores 0.90 (whipsawed by the chop); at 300 bps it enters the one rally too late (1.023);
200 bps is the middle of a plateau (MA_SLOW 24 and 48 with the same band score 1.033 and
1.016), not a spike.

## Measured results

Practice window (2026-12-01T00:15Z → 2026-12-04T00:00Z, 288 steps), graded with the kit's
own `grade-local` (process driver; the local replay harness gives identical numbers):

| entry | score (pBTC) | final BTC | worst drawdown | filled trades |
|---|---|---|---|---|
| this bot | 1,040,822,597,248 | 1.063067 | 2.09% (20,925 ppm) | 4 (ETH 1, RAY 3) |
| kit momentum baseline | 620,892,344,722 | 0.787967 | 21.20% (212,032 ppm) | 440 |

Fees paid: 9,179,750,800 pBTC. Rejected decisions: 0 of 864. Two executions of the bot give
byte-identical decisions on every line (the bot has no randomness, no clock and no state
outside its ledger).

Robustness, same parameters, replayed standalone from 1 BTC on sub-windows:

| window | score | final BTC | worst drawdown | trades |
|---|---|---|---|---|
| first half (steps 1–144) | 0.985437 | 0.996130 | 1.07% | 1 |
| second half (steps 145–288) | 1.044512 | 1.066835 | 2.09% | 2 |
| quarters Q1 / Q2 / Q3 / Q4 | 1.000000 / 0.985437 / 1.000000 / 1.004909 | — | ≤1.75% | 0 / 1 / 0 / 2 |
| practice window time-reversed (a falling-market mirror) | 0.976434 | 0.989536 | 1.32% | 2 |

Read honestly: in choppy or falling tapes this bot loses a little (worst measured −2.4% on
the reversed window) because a confirmed-trend entry is sometimes a bear-market bounce; in a
trending tape it captures a good part of the move with shallow drawdown. It never risks the
deep drawdowns that the score's (1 − D) factor punishes most.
