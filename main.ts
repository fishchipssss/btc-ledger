// BTC Ledger entry: a regime-gated trend rider with a trailing take-profit rotation whose
// redeployment is credited in the same step the sale fills, a late-phase drawdown guard,
// and a drawdown-gated persistence-weakness exit for positions that grind under their
// average while the book is already underwater.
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
// Design (full anatomy and sweep record in STRATEGY.md): dissecting the practice window
// showed a slow, smooth three-asset grind upward with one synchronized late rally — a
// window where plain buy-and-hold of ETH (1.0689) beat every strict trend follower, because
// strict confirmation (v1/v7: price 1.75-2% above a rising SMA32) entered only at step ~231
// and churned in the flat first 200 steps. The meat was in being invested early and staying
// invested; the danger was a falling window, where the same looseness bleeds. So this bot
// splits the problem: a basket regime gate decides WHETHER loose entries are allowed at
// all, per-asset ride rules decide WHEN, and a trailing take-profit decides when a winner
// has peaked and its capital should rotate.
//
//   Regime gate: the equal-weight basket index (mean of the three assets' log closes) must
//   sit above its own SMA48. Below it, no new positions are opened — in a falling market
//   the bot simply stays in BTC. The gate is what lets the ride rules be loose safely:
//   on the time-reversed falling-market mirror of the practice window the gated rider
//   scores 0.9848 where the ungated one scores 0.9010.
//
//   Ride rules, per asset: enter with 50% of holdings (45% per-asset cap) as soon as the
//   close crosses above its SMA24 — no band, no slope-lag confirmation. Exit only when the
//   close falls a full 3% under its SMA32, so mid-rally shakeouts (the practice window's
//   steps 150-221 dip) do not throw the bot out. On top sits the inherited equity brake:
//   a 5% fall from the step-close equity peak flattens everything for 16 steps.
//
//   Trailing take-profit (inherited from v12, transplanted there from v9 and re-tuned):
//   once a position's highest close is at least 4.50% over its average fill price, the
//   position is sold when the close gives back 2.50% from that peak. This is not a
//   defensive stop — the wide trend exit above remains the downside protection. It is a
//   rotation trigger: on the practice window it banks the RAY position at step ~255 after
//   its peak rolls over, and the freed cash buys SOL's late cross for the final stretch,
//   which the plain rider (v10) could never afford because its cash was fully deployed.
//   The arm/give-back pair sits on a measured plateau, not on a fitted point: with the
//   redeployment credit active, arm 360-540 bps and give-back 250-275 bps all produce
//   identical decisions on every window (see STRATEGY.md §3 for the edges).
//
//   Same-step redeployment credit (the v16 addition): the replay fills every pending
//   order before the first line of a step, so when a trailing sale fills at a step's
//   opens, the proceeds are already in the balance while that step's lines are answered.
//   But a per-asset mirror like this one settles the sale only when the sold asset's own
//   line arrives — for RAY that is the LAST line of the step — so the redeployment used
//   to wait one extra step purely as a bookkeeping artifact: on the practice window the
//   SOL buy was decided at step 256 instead of 255 and filled a full step later, at an
//   open 0.97% higher, for no economic reason. The entry's cash check therefore credits
//   the anticipated proceeds of a trailing sale decided on the previous step, estimated
//   at the sold asset's latest close (the sale itself still settles exactly when its
//   line arrives). Only trailing sales qualify — proceeds of a defensive exit (trend
//   break, brake) never fund an instant re-entry. The signal side is unchanged: the
//   redeployment still needs the candidate's own SMA24 cross, the gate and the cap.
//
//   Late-phase guard (the v18 addition): the stress round found the skeleton's one
//   bounded weakness — in a slow grind down (the fully sign-flipped practice tape) the
//   close rides only ~2% under its SMA32, never reaching the 3% trend exit, so the 5%
//   equity brake is the only backstop and fires late and staggered (decided steps 242
//   and 248 on that tape), capping the score at 0.8997. From step 230 on, a shallower
//   3% fall from the equity peak therefore flattens everything and locks the bot out
//   for the rest of the window: that late, there is no time to earn back a reversal,
//   and the score's drawdown factor punishes riding one to the end. On the flipped tape
//   the guard flattens both positions at step 232 (drawdown capped at 3.47%) and lifts
//   the score to 0.944031. On every benign window it is inert by construction: the
//   practice window's own worst drawdown is 2.46%, under the 3% threshold, and both
//   half windows end before step 230 — v18's answers on the full window, both halves
//   and the mirror are byte-identical to v16's. STRATEGY.md §1 has the full grid, the
//   ±20% plateau probes and the falsified alternative (a volatility-adaptive exit band).
//
//   Persistence-weakness exit (the v19 addition, a ChatGPT-proposed module transplanted
//   into the v18 skeleton at its own suggestion — not its standalone rebuild): a held
//   position is sold in full when three conditions coincide: (A) the portfolio's live
//   equity is 3.00% or more under its step-close peak — the drawdown gate; (B) at least
//   6 of the asset's last 8 closes sat at or below its SMA32 x (1 - 1.00%) — persistent
//   weakness, not a one-step dip; (C) trend confirmation — SMA32 has stalled over 8
//   steps (rise <= 0.05%) or the basket gate is off. While the drawdown gate is open, no
//   new ordinary entries are taken; the one exemption is the same-step redeployment
//   funded by a trailing sale filling at the current step's opens, which is the
//   rotation mechanism itself, not a fresh risk decision. The module is defensive: its
//   sales are not trailing sales and fund no instant re-entry.
//
//   Why the module can only act in hostile tapes: the practice window's worst drawdown
//   is 2.46%, under even the loosest swept gate (3.00%), so condition A never opens on
//   any benign window — measured trigger count on the full window is zero, and v19's
//   answers on the full window, both halves and the mirror are identical to v18's. Its
//   measured gain is on the late-reversal tape (laterev): the module exits ETH decided
//   step 229, two steps before the late-phase guard's flatten (decided 231), capping
//   the drawdown at 4.62% instead of 5.76% and lifting the score from 0.899002 to
//   0.920860. On the decline tape it never fires (the drawdown accrues so slowly that
//   the gate opens only at step 231, the guard's own moment, and persistence fails
//   there anyway) — the guard does that tape's work alone, and the module neither
//   helps nor taxes it. ChatGPT's specified calibration (3.25% gate, 1.25% depth) was
//   measured inert on every window — in a slow grind the close rides only ~1% under
//   its SMA32, so the 1.25% depth is unsatisfiable — and was recalibrated on a swept
//   plateau (see STRATEGY.md).
//
// Practice-window results (official grade-local arithmetic; both halves and the mirror
// are the kit simulator's sub-windows): full score 1,074,881,178,471 pBTC (1.074881) —
// final 1,101,971,871,605 pBTC, worst drawdown 2.46%, 4 trades — identical to v18 on
// every benign window; first half 0.980613, second half 1.075169, falling-market mirror
// 0.984818, zero rejected decisions on every window, two runs byte-identical. The gains
// live entirely in the hostile synthetic windows (see STRATEGY.md).

import { createInterface } from 'node:readline';

const STEP_MS = 900_000;
const QTY_PER_UNIT = 10n ** 12n;
const START_PBTC = 10n ** 12n;

// Strategy parameters (chosen on plateaus across four windows; see STRATEGY.md).
const MA_ENTRY = 24; // enter when the close crosses above SMA(MA_ENTRY)
const ENTRY_BAND_BPS = 0; // no extra band over the entry average
const MA_EXIT = 32; // exit reference average
const EXIT_BAND_BPS = 300; // exit only when the close is this far under SMA(MA_EXIT)
const BUY_PCT = 50; // each buy spends this percent of total holdings
const ASSET_CAP_PCT = 45; // never let one asset exceed this percent of total holdings
const REENTRY_STEPS = 2; // steps after a sell decision before the same asset may be bought again
const GATE_MA = 48; // basket regime gate: basket index must be above its SMA(GATE_MA)
const BRAKE_DD_BPS = 500; // equity brake: flatten after a 5.00% fall from the peak
const BRAKE_COOLDOWN = 16; // steps (4 hours) with no new buys after the brake fires
const LATE_START_STEP = 230; // late-phase guard arms from this step index on
const LATE_BRAKE_DD_BPS = 300; // late-phase guard: flatten and lock after this fall from the equity peak
const TRAIL_ARM_BPS = 450; // trailing take-profit arms once a position's peak close is this far over its average fill
const TRAIL_GIVE_BPS = 250; // ... and then sells when the close falls this far under that peak close
const WEAK_DD_BPS = 300; // weakness module: portfolio drawdown that arms the persistence-weakness exit
const WEAK_PERSIST_MIN = 6; // weakness module: at least this many of the last 8 closes must be weak
const WEAK_DEPTH_BPS = 100; // weakness module: a close at or below SMA32 x (1 - this) counts as weak
const WEAK_FLAT_BPS = 5; // weakness module: SMA32's 8-step rise at or below this (0.05%) counts as stalled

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
  /** True when this sell is a trailing take-profit (a rotation trigger, not a defensive exit). */
  trail: boolean;
}

interface AssetState {
  closes: bigint[];
  qty: bigint;
  pending: Pending | null;
  lastSellStep: number; // step index of the last sell decision (-1: never)
  avgEntry: bigint; // quantity-weighted average fill price of the open position (0: flat)
  peakClose: bigint; // highest close seen while the position is open (for the trailing take-profit)
}

const UNIVERSE = ['ETH', 'SOL', 'RAY'];
const assets = new Map<string, AssetState>();
let btc = START_PBTC;
let waitingBuySpend = 0n; // spends of buy orders decided but not yet settled
let lastClose = new Map<string, bigint>();

let stepT = -1; // t of the step currently being answered
let peakEquity = START_PBTC;
let brakeUntilStep = -1; // buys blocked while stepIndex <= this
let flattenArmed = false; // brake fired: sell everything on each asset's next line
let lateLock = false; // late-phase guard fired: no new buys for the rest of the window
let stepIndex = -1;
// Basket index history (mean of log closes), one point per step, appended on the last
// universe asset's line of the step when every asset's close for the step is current.
const basketHist: number[] = [];

function stateOf(asset: string): AssetState {
  let s = assets.get(asset);
  if (s === undefined) {
    s = { closes: [], qty: 0n, pending: null, lastSellStep: -1, avgEntry: 0n, peakClose: 0n };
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
    if (s.qty === 0n) { s.avgEntry = 0n; s.peakClose = 0n; }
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
  // Late-phase guard: late in the window a shallower fall from the peak flattens everything
  // and locks the bot out for the rest of the window — there is no time left to earn back a
  // late reversal, and the score's drawdown factor punishes riding one to the end. Unlike
  // the ordinary brake there is no cooldown-and-retry: the lock is permanent.
  if (stepIndex >= LATE_START_STEP && e * 10000n < peakEquity * BigInt(10000 - LATE_BRAKE_DD_BPS)) {
    flattenArmed = true;
    lateLock = true;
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
function sellAll(s: AssetState, c: Candle, trail = false): string | null {
  if (s.qty <= 0n || s.pending !== null) return null;
  const want = equity(); // pct 100 of E always covers the whole position
  const q = (want * QTY_PER_UNIT) / c.close;
  if (q === 0n) return null;
  s.pending = { side: 'sell', amount: q >= s.qty ? s.qty : q, decidedT: c.t, trail };
  s.lastSellStep = stepIndex;
  return '{"action":"sell","pct":100}';
}

/** Sum of the last w closes, or null when the history is shorter than w. */
function smaTail(closes: bigint[], w: number): bigint | null {
  if (closes.length < w) return null;
  let t = 0n;
  for (let i = closes.length - w; i < closes.length; i++) t += closes[i]!;
  return t;
}

/** Sum of the w closes ending at index end (inclusive), or null when out of range. */
function smaSumAt(closes: bigint[], end: number, w: number): bigint | null {
  if (end < w - 1 || end >= closes.length) return null;
  let t = 0n;
  for (let i = end - w + 1; i <= end; i++) t += closes[i]!;
  return t;
}

/**
 * Proceeds the replay will credit at this step's opens for a trailing take-profit sell decided
 * on the previous step, estimated at the sold asset's latest close. The replay fills every
 * pending order before the step's first line, so by the time another asset's line of this step
 * is answered the cash is already there — but this bot settles the sale only when the sold
 * asset's own line arrives (the last line of the step for RAY), so without this credit the
 * rotation redeployment waits a whole extra step for no economic reason. Only trailing sells
 * qualify: a defensive exit (trend break, brake) must not fund an instant re-entry. The amount
 * is an estimate (latest close, not the fill open); the spend it funds is still the ordinary
 * BUY_PCT of equity, and the sale itself settles exactly when its line arrives.
 */
function anticipatedProceeds(): bigint {
  let sum = 0n;
  for (const [a, s] of assets) {
    const p = s.pending;
    if (p !== null && p.side === 'sell' && p.trail && p.decidedT === stepT - STEP_MS) {
      const last = lastClose.get(a);
      if (last !== undefined) sum += afterFee(value(p.amount, last));
    }
  }
  return sum;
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
  if (s.closes.length > 400) s.closes.splice(0, s.closes.length - 400);
  if (s.qty > 0n && c.close > s.peakClose) s.peakClose = c.close;

  // One basket point per step, appended on the last universe asset's line, when every
  // asset's close for this step is in.
  if (c.asset === UNIVERSE[UNIVERSE.length - 1]) {
    let ok = true;
    let acc = 0;
    for (const a of UNIVERSE) {
      const p = lastClose.get(a);
      if (p === undefined) {
        ok = false;
        break;
      }
      acc += Math.log(Number(p));
    }
    if (ok) {
      basketHist.push(acc / UNIVERSE.length);
      if (basketHist.length > 400) basketHist.shift();
    }
  }

  // The brake, once armed, flattens every position on its next line and then stands down.
  if (flattenArmed) {
    const r = sellAll(s, c);
    return r !== null ? r : HOLD;
  }

  // The regime gate, read from completed steps: on when the basket index sits above its
  // own SMA(GATE_MA). While the history is shorter than the gate average the gate is off.
  let gateOk = false;
  if (basketHist.length >= GATE_MA) {
    let t = 0;
    for (let i = basketHist.length - GATE_MA; i < basketHist.length; i++) t += basketHist[i]!;
    gateOk = basketHist[basketHist.length - 1]! * GATE_MA > t;
  }

  if (s.qty > 0n) {
    // Trailing take-profit: once the position's peak close is TRAIL_ARM_BPS over its
    // average fill price, sell when the close gives back TRAIL_GIVE_BPS from that peak.
    // The cash this frees can rotate into another asset whose cross comes later.
    if (s.avgEntry > 0n && s.peakClose > 0n
      && s.peakClose * 10000n >= s.avgEntry * BigInt(10000 + TRAIL_ARM_BPS)
      && c.close * 10000n <= s.peakClose * BigInt(10000 - TRAIL_GIVE_BPS)) {
      const r = sellAll(s, c, true);
      if (r !== null) return r;
    }
    // Persistence-weakness exit (the v19 module): all three conditions at this asset's
    // line — (A) live equity at/past WEAK_DD_BPS under the step-close peak, (B) at least
    // WEAK_PERSIST_MIN of the last 8 closes at or below SMA32 x (1 - WEAK_DEPTH_BPS),
    // each against its own trailing SMA32, (C) SMA32 stalled over 8 steps or the basket
    // gate off. A defensive exit: not a trailing sale, funds no instant re-entry.
    {
      const eNow = equity();
      if (eNow * 10000n < peakEquity * BigInt(10000 - WEAK_DD_BPS)) {
        const n = s.closes.length;
        let weak = 0;
        for (let k = 0; k < 8; k++) {
          const idx = n - 1 - k;
          const sum = smaSumAt(s.closes, idx, MA_EXIT);
          if (sum !== null && s.closes[idx]! * BigInt(MA_EXIT) * 10000n <= sum * BigInt(10000 - WEAK_DEPTH_BPS)) weak++;
        }
        if (weak >= WEAK_PERSIST_MIN) {
          const now32 = smaSumAt(s.closes, n - 1, MA_EXIT);
          const old32 = smaSumAt(s.closes, n - 9, MA_EXIT);
          const stalled = now32 !== null && old32 !== null
            && now32 * 10000n <= old32 * BigInt(10000 + WEAK_FLAT_BPS);
          if (stalled || !gateOk) {
            const r = sellAll(s, c);
            if (r !== null) return r;
          }
        }
      }
    }
    // Trend exit: the close a full EXIT_BAND under the exit average. Deliberately loose —
    // the gate, not the exit, is what protects against a falling market.
    const sumExit = smaTail(s.closes, MA_EXIT);
    if (sumExit !== null && c.close * BigInt(MA_EXIT) * 10000n < sumExit * BigInt(10000 - EXIT_BAND_BPS)) {
      const r = sellAll(s, c);
      if (r !== null) return r;
    }
    return HOLD;
  }

  // Entry: gate on, the close above its entry average, cash and caps permitting. The cash
  // check credits a trailing sale that fills at this step's opens (anticipatedProceeds).
  if (s.pending !== null || lateLock || stepIndex <= brakeUntilStep || stepIndex - s.lastSellStep <= REENTRY_STEPS) return HOLD;
  if (!gateOk) return HOLD;
  // Weakness module, entry side: while the portfolio drawdown is at/past WEAK_DD_BPS, no
  // new ordinary entries. Recorded choice on the rotation exemption: only the same-step
  // redeployment funded by a trailing sale filling at this step's opens
  // (anticipatedProceeds() > 0) is exempt — it is the rotation mechanism itself, not a
  // fresh risk decision; a rotation entry on any later step counts as ordinary.
  if (anticipatedProceeds() === 0n && equity() * 10000n < peakEquity * BigInt(10000 - WEAK_DD_BPS)) return HOLD;
  const sumEntry = smaTail(s.closes, MA_ENTRY);
  if (sumEntry === null) return HOLD;
  if (c.close * BigInt(MA_ENTRY) * 10000n > sumEntry * BigInt(10000 + ENTRY_BAND_BPS)) {
    const e = equity();
    const posValue = value(s.qty, c.close);
    if (posValue * 100n < e * BigInt(ASSET_CAP_PCT)) {
      const want = (e * BigInt(BUY_PCT)) / 100n;
      if (want > 0n && want <= btc - waitingBuySpend + anticipatedProceeds()) {
        s.pending = { side: 'buy', amount: want, decidedT: c.t, trail: false };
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
