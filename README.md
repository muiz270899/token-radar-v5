# token-radar-v5

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/muiz270899/token-radar-v5/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/muiz270899/token-radar-v5/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Exhibit Ledger: a token launch radar for make.fun's "Build the best token
launch radar" bounty, built evidence-first. It reads the sealed DeFiLlama
snapshot of 758 protocols and accounts for every one: 416 already trade a
token, 133 are wrapped, staked, bridged or exchange forms of traded tokens
(the giants are named on the cover, never ranked), and the remaining 209
pre-token protocols are all ranked — including the full 40-protocol
watchlist — by implied value.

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

Limitations are printed on the cover, not buried: the value miss is wide,
the odds signal is modest, and value × odds is not two independent draws.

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
limitations strip, sortable/filterable board, and a detail view per
protocol with formula build-up, nearest priced peers, wage ledger and the
farm plan.

## Files

- `main.ts` — the program: snapshot in, hand-in out.
- `lib/model.ts` — classification, value and odds fits, held-out tests,
  farm economics, board self-check.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored
  unchanged as the bounty requires.
- `dashboard/` — static page (index.html, app.css, app.js), no network.
- `screenshots/` — cover evidence wall, detail view, FARM-filtered board.
- `.makefun/owner.json` — repo-owner claim naming the account wallet.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
