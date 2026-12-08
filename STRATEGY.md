# Strategy — regime-gated trend rider, take-profit rotation, late-phase guard, persistence-weakness exit (v19)

An entry for make.fun's BTC Ledger contest (ETH / SOL / RAY, BTC-quoted 15-minute candles,
score = final BTC × (1 − worst step-close drawdown), 0.3% fee per fill at the next candle's
open). v19 is v18 unchanged plus exactly one new mechanism — a **drawdown-gated
persistence-weakness exit** — proposed by ChatGPT as a portable module and transplanted
into the v18 skeleton at the proposer's own suggestion (its standalone rebuild changed
unrelated behaviour — the re-entry lock, a 90% proceeds credit, rotation target choice —
and was not used). This note records the round: the module as specified, the diagnosis of
why the specified calibration is inert, the recalibration sweep, and the adopted point.

## 1. The inherited skeleton (v18, unchanged)

The basket regime gate (equal-weight basket index above its SMA48 or no new positions),
per-asset ride entries (50% of holdings, 45% cap, close above SMA24), the wide trend exit
(close 3% under SMA32), the 5% equity brake with its 16-step cooldown, the trailing
take-profit (arm +4.50% over average fill, sell on a 2.50% give-back) with the same-step
redeployment credit, the late-phase guard (from step 230, a 3% fall from the equity peak
flattens everything and locks the window), and the exact BigInt ledger. v18's own round —
the guard's grid, the falsified volatility-adaptive band, the hostile-window anatomy — is
recorded in that repository's STRATEGY.md and carries over verbatim.

## 2. The module as specified, and the transplant choices

ChatGPT's specification (conversation of 2026-12-08): sell a held position in full when
three conditions coincide —

- **A (drawdown gate):** portfolio equity drawdown ≥ 3.25% (325 bps);
- **B (persistence):** at least 6 of the asset's last 8 closes ≤ SMA32 × (1 − 1.25%);
- **C (trend confirmation):** SMA32's 8-step rise ≤ 0.05%, or the basket (log-mean) below
  its SMA48.

Plus: while the drawdown is at/past the gate, no new ordinary entries. Its core argument
for benign-window safety: the practice window's worst drawdown is 2.46% < 3.25%, so the
gate never opens there and the module's trigger count on the practice window is zero.

Transplant decisions, recorded: condition A is evaluated in v18's own caliber — live
`equity()` at the asset's line against the step-close `peakEquity` — at the moment the
held asset's line is answered, alongside the other exits. The module's sale is a defensive
exit (not marked `trail`), so its proceeds fund no instant re-entry. On the entry-side
block, one exemption was chosen: a buy funded by a trailing sale filling at the current
step's opens (`anticipatedProceeds() > 0`) is **not** blocked — that redeployment is the
rotation mechanism itself, not a fresh risk decision; a rotation entry on any later step
counts as ordinary and is blocked while the gate is open.

## 3. Diagnosis: the specified calibration (325 / 6-of-8 / 1.25%) is inert

Measured first, exactly as specified, on all seven windows. The module fired **zero
times on every window**; all seven scores were v18's to the digit. Instrumented
diagnosis (condition-by-condition, per held-asset line):

- **Practice window (full):** condition A never holds — worst drawdown 2.46% < 3.25%.
  The proposer's core argument is **verified**: trigger count 0, answers identical to v18.
- **decline:** A holds for a held asset exactly once — step 231, SOL — the very step-close
  at which the late-phase guard arms (guard flattens decided 232). The drawdown on this
  tape accrues so slowly that the gate simply opens too late to beat the guard anywhere.
  And B fails there anyway (weak count 2/8): the module can do nothing on this tape at
  any calibration of A.
- **laterev:** A holds only at step 230 (ETH weak 2/8, RAY weak 4/8; C true on both) —
  again the guard's own moment, and B fails.
- **vol20:** A holds on 91 held-asset lines from step 88, but the weak-count histogram is
  0 on 86 of them (max 5/8): in doubled volatility the closes whipsaw around SMA32
  instead of camping under it.

**Condition B's depth is the binding failure.** In a slow grind the close rides only
~1% under its SMA32 (the gap is the grind's slope times the average's ~16-step lag), so
"1.25% below SMA32, 6 of the last 8" is a signature of a decisive selloff, not of the
grind-down tapes that are this skeleton's measured weakness. The module as specified is
calibrated for a different kind of decline than the ones it was built to fix.

## 4. Recalibration sweep (pre-registered grid)

Grid: gate {300, 325, 350} × persistence {5, 6} × depth {100, 125, 150} bps — 18 cells,
all seven windows each, kit engine arithmetic, 0 rejected decisions in every cell.

The four benign windows are **identical to v18 in all 18 cells** (their worst drawdowns —
2.46% / 1.82% / 2.09% / 1.33% — are under even the loosest gate, 300 bps, so condition A
is structurally closed there). `decline` is 0.944031 in all 18 cells (the guard's work;
§3). The moving windows:

| gate | persist | depth | laterev | vol20 | module fires (all windows) |
|---|---|---|---|---|---|
| 300 | 5 | 100 | **0.930891** | 0.925621 | 4 |
| 300 | 5 | 125 | 0.899002 | 0.925832 | 1 |
| 300 | 5 | 150 | 0.899002 | 0.925832 | 0 |
| 300 | 6 | 100 | **0.920860** | 0.925832 | 1 |
| 300 | 6 | 125 | 0.899002 | 0.925832 | 0 |
| 300 | 6 | 150 | 0.899002 | 0.925832 | 0 |
| 325 | 5 | 100 | 0.918564 | 0.925621 | 4 |
| 325 | 5 | 125 | 0.899002 | 0.925832 | 1 |
| 325 | 6 | 100 | 0.908600 | 0.925832 | 1 |
| 325 | 6 | 125 | 0.899002 | 0.925832 | 0 |
| 350 | 5 | 100 | 0.918564 | 0.925621 | 3 |
| 350 | 5 | 125 | 0.899002 | 0.925832 | 0 |
| 350 | 6 | 100 | 0.908600 | 0.925832 | 1 |
| 350 | 6 | 125 | 0.899002 | 0.925832 | 0 |

(Remaining depth-150 cells are inert like their 125 counterparts. v18 baselines:
laterev 0.899002, vol20 0.925832.)

Reading the grid:

- **Depth is an on/off cliff, not a score slope.** At depth ≥ 125 the module is inert
  almost everywhere (B unsatisfiable in a grind, §3); at depth 100 the *entire*
  gate × persistence face improves laterev (+0.0096 to +0.0319). The cliff is a
  calibration fact about the grind's ~1% price-to-average gap, not a fitted point on a
  score surface.
- **Persistence 6/8 is what keeps vol20 clean.** At 5/8 the module also fires inside
  vol20's whipsaw and costs −0.000211 there (0.925621); at 6/8 vol20 is untouched at
  every gate value.
- **Gate 300–350 is a plateau of improvement** at (6, 100): laterev 0.920860 / 0.908600 /
  0.908600. 300 is adopted — earliest gate, best cell, interior of the improving region
  on every axis that moves.

**Adopted: gate 300 bps, persistence 6-of-8, depth 100 bps** (flat threshold unchanged
at 5 bps — it was never the binding condition; C was true on every A-held line that
mattered, via SMA32 stall, the gate being off, or both).

## 5. Measured results at the adopted point (kit simulator, exact pBTC)

Benign windows — identical to v18 (the module's trigger count is zero on each; the full
window's answers were verified trade-for-trade, and all four scores match v18's exact
pBTC figures):

| Window | Score | Final BTC | Worst DD | Trades | Rejected |
|---|---|---|---|---|---|
| Full (288 steps) | **1,074,881,178,471** (1.074881) | 1,101,971,871,605 | 2.46% | 4 | 0 |
| First half | 980,613,256,240 (0.980613) | 998,778,371,316 | 1.82% | 2 | 0 |
| Second half | 1,075,169,459,369 (1.075169) | 1,098,168,892,467 | 2.09% | 4 | 0 |
| Mirror (reversed) | 984,817,958,806 (0.984818) | 998,132,630,651 | 1.33% | 2 | 0 |

Hostile synthetic windows (same deterministic constructions as the v17/v18 rounds):

| Window | v18 score | v19 score | Δ | v19 DD | Trades | Rejected |
|---|---|---|---|---|---|---|
| laterev | 899,001,990,239 (0.899002) | **920,859,957,966 (0.920860)** | **+0.021858** | 4.62% | 4 | 0 |
| decline | 944,030,877,741 (0.944031) | 944,030,877,741 (0.944031) | 0 | 3.47% | 4 | 0 |
| vol20 | 925,832,381,296 (0.925832) | 925,832,381,296 (0.925832) | 0 | 5.06% | 4 | 0 |

Two runs byte-identical on every window; zero rejected decisions everywhere.

**Trigger anatomy on laterev (the one moving window).** The module fires exactly once:
ETH, decided step **229** — the reversal (steps 216+) has by then held ETH's closes
≥1.00% under its SMA32 for 6 of 8 steps with SMA32 stalled and the basket gate off, and
the live drawdown has crossed 3.00%. v18's late-phase guard arms at the step-230
close-out and flattens decided step **231**; the module therefore takes ETH out **two
steps earlier** than the guard, and the guard still flattens the remaining position
(RAY) on its own schedule. Drawdown caps at 4.62% instead of 5.76%.

## 6. Module vs late-phase guard: complementary, partially overlapping, no conflict

- **decline — overlap, guard wins the race.** The gate opens only at step 231, the
  guard's own step, and persistence fails there regardless; the guard does all the work
  and the module is a bystander. No interference: the score is the guard's 0.944031 to
  the digit.
- **laterev — complementary.** The module is per-asset and has no step-230 arming
  condition, so it can act at 229 where the guard cannot; the guard remains the
  whole-book backstop for whatever the module does not catch (here: RAY, flattened at
  231 on the guard's schedule). Neither mechanism's action changes the other's
  behaviour on this tape beyond removing the position the module already sold.
- **vol20 — module inert by design at the adopted point.** Persistence 6/8 is not met
  amid the whipsaw; the brake handles this tape as before. (At 5/8 the module *would*
  fire here and cost 0.000211 — measured, and the reason 6/8 was adopted.)
- **Benign windows — module structurally inert.** The drawdown gate cannot open
  (worst benign drawdown 2.46% < 3.00%), so there is nothing for it to conflict with.

One asymmetry worth recording: the guard locks the window (no re-entry, ever); the
module does not lock — after a module exit the skeleton's ordinary rules (gate, re-entry
delay, and the module's own entry-side drawdown block) govern what happens next. The
entry-side block is itself bounded by the same gate: it can only refuse entries while
the book is ≥3.00% underwater, a state no benign window reaches.

## 7. Adoption discipline and verification

Bars set before testing: benign windows all ≥ v18 (full ≥ 1.074881, mirror ≥ 0.984818,
halves ≥ 0.980613 / 1.075169); at least one hostile window up ≥ +0.02 with none below
v18; 0 rejected decisions; deterministic. The module **as specified** (325/6/125) fails
the improvement bar (inert everywhere). The recalibrated point (300/6/100) passes every
bar: benign windows identical, laterev +0.021858, decline and vol20 unchanged, 0
rejections, two runs byte-identical, and the point sits inside the improving region of
the sweep grid rather than on an isolated spike (§4). v19 = v18 + the module at the
adopted calibration.

- The v19 repository's `main.ts` reproduces every number above through the kit
  simulator; official `grade-local` on the repository reproduces the full-window score
  (see README).
- Ledger reconciliation is v18's, unchanged in kind: the module adds one sell path
  through the existing `sellAll`, no new ledger path.

## 8. Honest risks

- **The proposer's headline prediction did not survive contact.** ChatGPT expected the
  module to trigger on the decline tape around steps 216–230 and lift it toward ~0.96;
  measured, the drawdown gate opens on that tape only at step 231 and persistence
  fails, so decline is entirely the guard's result. The module's one measured gain is
  on laterev, a tape the proposer did not single out. Its benign-window safety argument
  (the drawdown gate) *did* verify exactly as claimed.
- **The gain rests on one hostile tape and one firing.** laterev is a sign-flip
  construction of the practice window, and the improvement is a single ETH exit two
  steps early. The mechanism's logic (a persistently weak position in an underwater
  book, with a stalled trend, is sold without waiting for the 3% band or the 5% brake)
  is tape-independent, but the +0.0219 is a single-construction measurement.
- **Depth 100 bps is a cliff edge by construction.** A finals tape whose grind rides
  1.1% under SMA32 instead of 1.0% behaves like the 125 cells (module inert — the v18
  result, no harm); one whose dips are sharper behaves like the depth-100 face. The
  failure mode in both directions is graceful (inertness or the measured behaviour),
  and the benign windows are unreachable by the module at any swept calibration.
- All of v18's §6 risks stand (the guard's false-lock tail, the redeployment credit's
  gap tail), and the standing structural fact is unchanged: this is a gated rider whose
  edge is being invested early in a slow bull; the gate (mirror 0.984818) remains the
  primary falling-market defence, the guard caps the late-window bleed, and the module
  now trims the one reversal shape — a grinding, persistent, per-asset slide inside an
  already-underwater book — that both of them see late.
