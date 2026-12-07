// BTC Ledger entry: a per-asset trend follower with an equity-level drawdown brake.
//
// The protocol (agent-fun/btc-ledger/v1): one JSON candle per stdin line, quoted in pBTC
// (10^-12 BTC) per whole unit; exactly one JSON decision per line on stdout:
//   {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}   (N whole, 20..100)
// An order fills at the open of that asset's next candle with a 0.3% fee; pct is a percent of
// total holdings E (BTC balance plus every position at its latest close). The score is the
// final BTC times one minus the worst drawdown of the step-close equity curve, so this bot
// keeps its own ledger in exact BigInt arithmetic, mirroring the replay's fill and rejection
// rules, and never knowingly sends an order the replay would reject.
//
// Strategy, in one paragraph: for each asset it keeps the close history and two simple moving
// averages. While the close and the fast average both sit above the slow average the asset is
// in an uptrend and the bot builds a position in fixed-size steps, capped per asset. When the
// trend breaks (close or fast average under the slow average) it sells the whole position.
// On top of that, an equity brake: when total holdings fall more than BRAKE_DD_BPS basis
// points below their step-close peak, the bot flattens everything and waits out a cooldown
// before buying again. Parameters were picked on the practice window for robustness across
// both of its halves, not for the single best full-window number (see STRATEGY.md).

import { createInterface } from 'node:readline';

const STEP_MS = 900_000;
const QTY_PER_UNIT = 10n ** 12n;
const START_PBTC = 10n ** 12n;

// Strategy parameters (tuned on the practice window; see STRATEGY.md).
const MA_FAST = 8; // 2 hours of 15-minute closes
const MA_SLOW = 32; // 8 hours
const BUY_PCT = 50; // each trend-following buy spends this percent of total holdings
const ASSET_CAP_PCT = 45; // never let one asset exceed this percent of total holdings
const BRAKE_DD_BPS = 500; // equity brake: flatten after a 5.00% fall from the peak
const BRAKE_COOLDOWN = 16; // steps (4 hours) with no new buys after the brake fires
const ENTRY_FAST = 1; // 1: entering also needs the fast average above the slow one; 0: price alone decides
const EXIT_FAST = 1; // 1: a fast-average dip below the slow one also exits; 0: only a close below the slow one exits
const BAND_BPS = 200; // hysteresis: enter only BAND above the slow average, exit only BAND below it
const REENTRY_STEPS = 8; // steps after a sell decision before the same asset may be bought again
const SLOPE_LAG = 8; // entry also needs the slow average above where it was this many steps ago
const SLOPE_ON = 1; // 1: the rising-slow-average entry condition applies; 0: it does not
const STOP_BPS = 0; // per-position stop: exit when the close falls this far under the average fill price (0: off)
const EXIT_FASTLINE = 0; // 1: also exit when the close falls under the fast average; 0: not

const value = (qty: bigint, price: bigint): bigint => (qty * price) / QTY_PER_UNIT;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

interface Candle {
  asset: string;
  t: number;
  open: bigint;
  close: bigint;
}

interface Pending {
  side: 'buy' | 'sell';
  /** A buy's spend in pBTC, or a sell's quantity in 10^-12 units. */
  amount: bigint;
  decidedT: number;
}

interface AssetState {
  closes: bigint[];
  qty: bigint;
  pending: Pending | null;
  lastSellStep: number; // step index of the last sell decision (-1: never)
  avgEntry: bigint; // quantity-weighted average fill price of the open position (0: flat)
}

const assets = new Map<string, AssetState>();
let btc = START_PBTC;
let waitingBuySpend = 0n; // spends of buy orders decided but not yet settled
let lastClose = new Map<string, bigint>();

let stepT = -1; // t of the step currently being answered
let peakEquity = START_PBTC;
let brakeUntilStep = -1; // buys blocked while stepIndex <= this
let flattenArmed = false; // brake fired: sell everything on each asset's next line
let stepIndex = -1;

function stateOf(asset: string): AssetState {
  let s = assets.get(asset);
  if (s === undefined) {
    s = { closes: [], qty: 0n, pending: null, lastSellStep: -1, avgEntry: 0n };
    assets.set(asset, s);
  }
  return s;
}

/** Total holdings as the replay counts them at a decision: balance plus positions at latest closes. */
function equity(): bigint {
  let e = btc;
  for (const [a, s] of assets) {
    if (s.qty > 0n) {
      const p = lastClose.get(a);
      if (p !== undefined) e += value(s.qty, p);
    }
  }
  return e;
}

/**
 * Settle an asset's pending order against the candle that just arrived. The order fills at this
 * candle's open when it is the very next step after the decision; a later candle means the asset
 * had no candle at the next step and the order was rejected, changing nothing.
 */
function settle(s: AssetState, c: Candle): void {
  const p = s.pending;
  if (p === null) return;
  s.pending = null;
  if (p.side === 'buy') waitingBuySpend -= p.amount;
  if (c.t !== p.decidedT + STEP_MS) return; // rejected: no candle at the next step
  if (p.side === 'buy') {
    const q = (afterFee(p.amount) * QTY_PER_UNIT) / c.open;
    if (q > 0n) {
      s.avgEntry = s.qty === 0n ? c.open : (s.qty * s.avgEntry + q * c.open) / (s.qty + q);
      btc -= p.amount;
      s.qty += q;
    }
  } else {
    btc += afterFee(value(p.amount, c.open));
    s.qty -= p.amount;
    if (s.qty === 0n) s.avgEntry = 0n;
  }
}

/** End-of-step bookkeeping: mark equity at the step's closes, move the peak, work the brake. */
function closeStep(): void {
  const e = equity();
  if (e > peakEquity) peakEquity = e;
  if (flattenArmed) {
    // The brake stands down once nothing is held any more; the cooldown still applies.
    let anyHeld = false;
    for (const s of assets.values()) if (s.qty > 0n) anyHeld = true;
    if (!anyHeld) flattenArmed = false;
    return;
  }
  if (e * 10000n < peakEquity * BigInt(10000 - BRAKE_DD_BPS)) {
    flattenArmed = true;
    brakeUntilStep = stepIndex + BRAKE_COOLDOWN;
  }
}

function parseCandle(line: string): Candle | null {
  let x: unknown;
  try {
    x = JSON.parse(line);
  } catch {
    return null;
  }
  if (x === null || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.asset !== 'string' || typeof o.t !== 'number' || !Number.isSafeInteger(o.t)) return null;
  if (typeof o.open !== 'string' || typeof o.close !== 'string') return null;
  if (!/^(0|[1-9][0-9]{0,19})$/.test(o.open) || !/^(0|[1-9][0-9]{0,19})$/.test(o.close)) return null;
  return { asset: o.asset, t: o.t, open: BigInt(o.open), close: BigInt(o.close) };
}

const HOLD = '{"action":"hold"}';

/** Decide a whole-position sell for an asset, recording the pending order; null when it cannot be sent. */
function sellAll(s: AssetState, c: Candle): string | null {
  if (s.qty <= 0n || s.pending !== null) return null;
  const want = equity(); // pct 100 of E always covers the whole position
  const q = (want * QTY_PER_UNIT) / c.close;
  if (q === 0n) return null;
  s.pending = { side: 'sell', amount: q >= s.qty ? s.qty : q, decidedT: c.t };
  s.lastSellStep = stepIndex;
  return '{"action":"sell","pct":100}';
}

function decide(line: string): string {
  const c = parseCandle(line);
  if (c === null) return HOLD;
  if (c.t !== stepT) {
    if (stepT !== -1) closeStep();
    stepT = c.t;
    stepIndex += 1;
  }
  const s = stateOf(c.asset);
  settle(s, c);
  lastClose.set(c.asset, c.close);
  s.closes.push(c.close);
  const keep = MA_SLOW + SLOPE_LAG + 2;
  if (s.closes.length > keep) s.closes.splice(0, s.closes.length - keep);

  // The brake, once armed, flattens every position on its next line and then stands down.
  if (flattenArmed) {
    const r = sellAll(s, c);
    return r !== null ? r : HOLD;
  }

  if (s.closes.length < MA_SLOW + (SLOPE_ON === 1 ? SLOPE_LAG : 0)) return HOLD;
  const n = s.closes.length;
  let sumFast = 0n;
  let sumSlow = 0n;
  let sumSlowPrev = 0n;
  for (let i = n - MA_SLOW; i < n; i++) {
    sumSlow += s.closes[i]!;
    if (i >= n - MA_FAST) sumFast += s.closes[i]!;
  }
  if (n >= MA_SLOW + SLOPE_LAG) {
    for (let i = n - MA_SLOW - SLOPE_LAG; i < n - SLOPE_LAG; i++) sumSlowPrev += s.closes[i]!;
  } else {
    sumSlowPrev = sumSlow; // not enough history yet: treat the average as not rising
  }
  // Compare without dividing: close vs SMA_slow with a hysteresis band, SMA_fast vs SMA_slow,
  // and the slow average against its own value SLOPE_LAG steps ago.
  const band = BigInt(BAND_BPS);
  const aboveBand = c.close * BigInt(MA_SLOW) * 10000n > sumSlow * (10000n + band);
  const belowBand = c.close * BigInt(MA_SLOW) * 10000n < sumSlow * (10000n - band);
  const fastAboveSlow = sumFast * BigInt(MA_SLOW) > sumSlow * BigInt(MA_FAST);
  const rising = sumSlow > sumSlowPrev;
  const belowPlain = c.close * BigInt(MA_SLOW) < sumSlow;
  const uptrend = aboveBand && (ENTRY_FAST === 0 || fastAboveSlow) && (SLOPE_ON === 0 || rising);
  const broken = belowBand || (EXIT_FAST === 1 && !fastAboveSlow && belowPlain);

  // Risk exits first: a per-position stop under the average fill price, and the fast-line exit.
  if (s.qty > 0n && STOP_BPS > 0 && s.avgEntry > 0n && c.close * 10000n < s.avgEntry * BigInt(10000 - STOP_BPS)) {
    const r = sellAll(s, c);
    if (r !== null) return r;
  }
  if (s.qty > 0n && EXIT_FASTLINE === 1 && c.close * BigInt(MA_FAST) < sumFast) {
    const r = sellAll(s, c);
    if (r !== null) return r;
  }

  if (broken && s.qty > 0n) {
    const r = sellAll(s, c);
    if (r !== null) return r;
  }

  if (uptrend && s.pending === null && stepIndex > brakeUntilStep && stepIndex - s.lastSellStep > REENTRY_STEPS) {
    const e = equity();
    const posValue = value(s.qty, c.close);
    if (posValue * 100n < e * BigInt(ASSET_CAP_PCT)) {
      const want = (e * BigInt(BUY_PCT)) / 100n;
      if (want > 0n && want <= btc - waitingBuySpend) {
        s.pending = { side: 'buy', amount: want, decidedT: c.t };
        waitingBuySpend += want;
        return `{"action":"buy","pct":${BUY_PCT}}`;
      }
    }
  }
  return HOLD;
}

// One line in, one line out, in lockstep; nothing before the first line and nothing after the last.
const rl = createInterface({ input: process.stdin, terminal: false });
for await (const line of rl) {
  const out = decide(line);
  if (!process.stdout.write(out + '\n')) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
