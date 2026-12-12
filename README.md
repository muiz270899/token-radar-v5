# token-radar-v5

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/muiz270899/token-radar-v5/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/muiz270899/token-radar-v5/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Exhibit Ledger: a token launch radar for make.fun's "Build the best token
launch radar" bounty, built evidence-first. It reads the sealed DeFiLlama
snapshot of 758 protocols and accounts for every one: 416 already trade a
token, 133 are wrapped, staked, bridged or exchange forms of traded tokens
(the giants are never ranked; the cover shows them as PROTO-G1…G5 and the
accounting note below the board names them), and the remaining 209
pre-token protocols are all ranked — including the full 40-protocol
watchlist — by implied value. The cover is an evidence wall: accounting
funnel, held-out tests, term verdicts and wage verdicts are answered
before the board starts, and no protocol name appears on it.

## The model

Implied value = value-if-it-launches, capped, × odds-it-launches. Both
halves are fitted from the snapshot and cross-validated inside the program
(deterministic 5-fold, slug-order split), so every printed metric is
recomputed on every run:

- **Value**: ridge regression of log10(market cap) on log10(TVL) and 7d
  growth over the 128 traded peers. Held-out median miss ×3.41 against a
  ×5.29 median-multiple baseline; range honesty 47% within ±0.5 log10,
  75% within ±1.0. Age, chain count, category effect and a slug-length
  placebo were each tested held-out and dropped or rejected — the
  verdicts are printed on the cover.
- **Cap**: value is capped at $190.6M, the 90th percentile of traded-peer
  market caps, before odds are multiplied in.
- **Odds**: logistic regression on years tokenless, category tokenised
  share and 7d growth. Held-out Brier 0.2252 (base-rate baseline 0.2476),
  AUC 0.709 against a 0.500 coin flip.
- **Farm verdicts are wages**: a disclosed $5,000 / 12-week scenario, 5%
  airdrop pool, gas + 6%/yr capital carry + friction charged, net $/hour
  against a $25/h FARM bar. Result: 9 FARM, 62 MARGINAL, 138 SKIP. The
  worst rows are named in a NEVER FARM strip. Every row carries a 5-step
  costed, timed farm plan.

## Evidence

Every printed metric is recomputed inside the program on every run
(deterministic 5-fold, slug-order split) and shown against its baseline:
value median miss ×3.41 vs ×5.29 baseline (36% improvement), range
honesty 47% / 75% inside ±0.5 / ±1.0 log10 vs 35% / 75% baseline, odds
Brier 0.2252 vs 0.2476 base-rate baseline, AUC 0.709 vs 0.500. Candidate
terms (age, chains, category, size, growth) and a slug-length placebo
are each tested held-out and printed KEPT, DROPPED or REJECTED. Two runs
are byte-identical and the board self-checks the gate's rules before
anything is written.

## Limitations — the four worst facts

1. The value miss is wide: half of held-out peers land outside ×3.41,
   and only 47% land inside ±0.5 log10.
2. The odds signal is modest: AUC 0.709 (+0.209 over a coin flip),
   Brier only ~9% better than predicting the base rate for everyone.
3. Value × odds is not two independent draws — both halves read the
   same age/size record — so the printed range is an honest width,
   not a confidence interval.
4. Farm wages assume a 5% airdrop pool shared pro-rata by position;
   a smaller pool or a snapshot that excludes farmers makes every
   verdict worse than printed.

## Decision log

- **Rank all 209 pre-token protocols, no cut.** The watchlist is a
  floor, never a ceiling; a top-200 cut would hide the tail the radar
  exists to find and make coverage look chosen.
- **Implied = capped value × odds, never value alone.** Uncapped value
  ranks giants first and calls it insight; cap plus odds is why the
  #1 row's own verdict is SKIP at a negative net wage.
- **Farm verdicts are wages with carry charged.** Gross-drop ranking
  flatters every row; net $/hour against a $25/h bar leaves 9 FARM.
- **Rejected: hand-tuned category multipliers.** They raise in-sample
  fit and fail held-out; category was tested as a term and dropped,
  so no name or category is hardcoded anywhere in the model.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

Node.js 22.18 or later, standard library only, no network. With no
arguments the program reads `/input/snapshot.json` and writes `/output`,
as in the grader. It writes `board.json`, `data.js`, `dashboard/`,
`screenshots/` and `dossier.json`, refuses a board that breaks the gate's
rules, and is deterministic: two runs are byte-identical (verified).

Open `out/dashboard/index.html` for the ledger: three evidence exhibits,
the four worst facts, sortable/filterable board, a detail view per
protocol with formula build-up, nearest priced peers, wage ledger and
the farm plan, and the decision log. Unit tests for the gate-facing
formulas run with `node --test tests/*.test.ts`.

## Files

- `main.ts` — the program: snapshot in, hand-in out.
- `lib/model.ts` — classification, value and odds fits, held-out tests,
  farm economics, board self-check.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored
  unchanged as the bounty requires.
- `dashboard/` — static page (index.html, app.css, app.js), no network.
- `screenshots/` — cover evidence wall, detail view, FARM-filtered
  board, and the full board (the gate allows 3–4 images).
- `tests/` — unit tests for snapshot parsing, exclusion rules, board
  gate checks and data-script escaping.
- `package.json` — module type and Node ≥22.18 engine, no dependencies.
- `.makefun/owner.json` — repo-owner claim naming the account wallet.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
