// Exhibit Ledger — token launch radar model (v5).
//
// Implied value = value-if-it-launches (capped) x odds-it-launches.
// Both halves are fitted from the sealed snapshot alone and both are
// cross-validated inside this program, so every number the dashboard
// prints is recomputed from the snapshot on every run:
//
//   value  ridge regression of log10(market cap) on log10(TVL) and 7d
//          growth, fitted on the traded peers that record both figures.
//          Candidate extra terms (age, chain count, category effect,
//          slug-length placebo) are each tested held-out and kept only
//          if they lower the held-out median fold error; the verdicts
//          are printed on the cover, kept or dropped.
//   odds   logistic regression for "records a token" on years tokenless
//          and the category's tokenised share, chosen the same way by
//          held-out Brier score against size/growth/chains/placebo.
//
// No protocol name is hardcoded. Exclusions are the house watchlist
// rules (wrapped/staked/bridged forms, exchanges) plus versioned
// follow-ons whose base already trades. Farm verdicts are wage-based:
// a disclosed $5,000 / 12-week scenario, gas + carry + friction charged,
// net dollars per hour against a $25/h FARM bar. Most rows fail it;
// that is the honest answer, printed as MARGINAL or SKIP.

export interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: Protocol[]; watchlist: string[];
}
export interface Scored {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; listed_at: string | null;
  age_years: number | null; watchlist: boolean; product_form: boolean;
  value_if_launch_usd: number; value_capped_usd: number;
  launch_odds_pct: number; implied_value_usd: number;
  range_low_usd: number; range_high_usd: number;
  farm_steps: string[]; farm_verdict: string;
  farm_cost_usd: number; farm_hours: number;
  farm_expected_gross_usd: number; farm_net_per_hour_usd: number;
  peers: { name: string; tvl_usd: number; mcap_usd: number; fold_miss: number }[];
}
export interface TermVerdict { term: string; held_out: string; verdict: string }
export interface Evidence {
  accounting: { total: number; tokenized: number; excluded_forms: number;
    ranked: number; watchlist_covered: number; watchlist_size: number;
    never_ranked_giants: string[] };
  value: { peers: number; median_fold: number; rmse_log10: number;
    baseline_median_fold: number; coverage_half_log: number;
    coverage_one_log: number; baseline_coverage_half_log: number;
    baseline_coverage_one_log: number; cap_usd: number; cap_basis: string;
    terms: TermVerdict[] };
  odds: { n: number; brier: number; baseline_brier: number; auc: number;
    terms: TermVerdict[] };
  farm: { scenario: string; farm_count: number; marginal_count: number;
    skip_count: number;
    never_farm: { rank: number; name: string; net_per_hour: number }[] };
  correlation_note: string;
}
export interface Radar {
  as_of: string; source: string; floor_usd: number;
  evidence: Evidence; rows: (Scored & { rank: number })[];
}

const DAY_MS = 86_400_000;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (typeof raw.as_of !== 'string' || !Array.isArray(raw.protocols)
      || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: expected as_of, protocols[] and watchlist[]');
  }
  for (const p of raw.protocols) {
    if (typeof p.slug !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new Error('snapshot: a protocol is missing slug or tvl_usd');
    }
  }
  return raw;
}

function ageYears(p: Protocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const start = Date.parse(`${p.listed_at}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, (end - start) / DAY_MS / 365.25);
}
const hasToken = (p: Protocol) => p.gecko_id !== null || p.symbol !== null;
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const percentile = (v: number[], q: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s[clamp(Math.floor(q * s.length), 0, s.length - 1)]!;
};

// ---------------------------------------------------------- exclusions
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge',
  'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const FORM_CATEGORIES = new Set([...EXCLUDED_CATEGORIES, 'Cross Chain Bridge']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const FORM_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken',
  'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export function isExcludedForm(p: Protocol, tokenizedNames: Set<string>): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (FORM_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return true;
  if (VERSIONED.test(p.name)
      && tokenizedNames.has(p.name.replace(VERSIONED, ''))) return true;
  return false;
}
const isProductForm = (p: Protocol) =>
  (p.category !== null && FORM_CATEGORIES.has(p.category))
  || VERSIONED.test(p.name) || FORM_WORD.test(p.name);

// ---------------------------------------------------------- linear fit
function ridge(X: number[][], Y: number[], lambda = 1): number[] {
  const n = X[0]!.length;
  const A = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) =>
      X.reduce((s, x) => s + x[i]! * x[j]!, 0) + (i === j && i > 0 ? lambda : 0)));
  const b = Array.from({ length: n }, (_, i) =>
    X.reduce((s, x, k) => s + x[i]! * Y[k]!, 0));
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[piv]![i]!)) piv = r;
    [A[i], A[piv]] = [A[piv]!, A[i]!]; [b[i], b[piv]] = [b[piv]!, b[i]!];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r]![i]! / A[i]![i]!;
      for (let c = i; c < n; c++) A[r]![c]! -= f * A[i]![c]!;
      b[r]! -= f * b[i]!;
    }
  }
  return b.map((v, i) => v / A[i]![i]!);
}
const dot = (w: number[], x: number[]) => w.reduce((s, wi, i) => s + wi * x[i]!, 0);

// ---------------------------------------------------------- value model
type ValueTerm = 'growth' | 'age' | 'chains' | 'category' | 'sluglen';
function valueFeatures(p: Protocol, asOf: string, terms: Set<ValueTerm>): number[] {
  const f = [1, Math.log10(Math.max(p.tvl_usd, 1)) - 8];
  if (terms.has('growth')) f.push(clamp(p.change_7d ?? 0, -30, 60) / 100);
  if (terms.has('age')) f.push(Math.min(ageYears(p, asOf) ?? 1.5, 6) / 3);
  if (terms.has('chains')) f.push(Math.min(p.chains.length, 8) / 4);
  if (terms.has('sluglen')) f.push(p.slug.length / 20);
  return f;
}
function fitValue(train: Protocol[], asOf: string, terms: Set<ValueTerm>) {
  const w = ridge(train.map((p) => valueFeatures(p, asOf, terms)),
    train.map((p) => Math.log10(p.mcap_usd!)));
  const catEffect = new Map<string, number>();
  if (terms.has('category')) {
    const resid = new Map<string, number[]>();
    for (const p of train) {
      const key = p.category ?? '(none)';
      const list = resid.get(key) ?? [];
      list.push(Math.log10(p.mcap_usd!) - dot(w, valueFeatures(p, asOf, terms)));
      resid.set(key, list);
    }
    for (const [key, list] of resid) {
      catEffect.set(key, (list.length / (list.length + 8)) * median(list));
    }
  }
  return (p: Protocol) => dot(w, valueFeatures(p, asOf, terms))
    + (catEffect.get(p.category ?? '(none)') ?? 0);
}
/** Deterministic 5-fold split by slug order; returns held-out residuals. */
function valueResiduals(peers: Protocol[], asOf: string, terms: Set<ValueTerm>): number[] {
  const order = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const resid: number[] = [];
  for (let k = 0; k < 5; k++) {
    const test = order.filter((_, i) => i % 5 === k);
    const train = order.filter((_, i) => i % 5 !== k);
    const predict = fitValue(train, asOf, terms);
    for (const p of test) resid.push(Math.log10(p.mcap_usd!) - predict(p));
  }
  return resid;
}
export const medianFold = (resid: number[]) =>
  median(resid.map((r) => 10 ** Math.abs(r)));
export const brierScore = (rows: { y: number; pr: number }[]) =>
  rows.reduce((s, r) => s + (r.pr - r.y) ** 2, 0) / rows.length;
export function aucScore(rows: { y: number; pr: number }[]): number {
  const pos = rows.filter((r) => r.y === 1).map((r) => r.pr);
  const neg = rows.filter((r) => r.y === 0).map((r) => r.pr);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

// ---------------------------------------------------------- odds model
type OddsTerm = 'size' | 'age' | 'growth' | 'catrate' | 'chains' | 'sluglen';
function categoryRates(rows: Protocol[]): Map<string, number> {
  const counts = new Map<string, [number, number]>();
  for (const p of rows) {
    const key = p.category ?? '(none)';
    const c = counts.get(key) ?? [0, 0];
    c[1]++; if (hasToken(p)) c[0]++;
    counts.set(key, c);
  }
  return new Map([...counts].map(([k, [t, n]]) => [k, (t + 2) / (n + 4)]));
}
function oddsFeatures(p: Protocol, asOf: string,
    rates: Map<string, number>, terms: Set<OddsTerm>): number[] {
  const f = [1];
  if (terms.has('size')) f.push(Math.log10(Math.max(p.tvl_usd, 1)) - 8);
  if (terms.has('age')) f.push(Math.min(ageYears(p, asOf) ?? 1.5, 6) / 3);
  if (terms.has('growth')) f.push(clamp(p.change_7d ?? 0, -30, 60) / 100);
  if (terms.has('catrate')) f.push((rates.get(p.category ?? '(none)') ?? 0.55) - 0.55);
  if (terms.has('chains')) f.push(Math.min(p.chains.length, 8) / 4);
  if (terms.has('sluglen')) f.push(p.slug.length / 20);
  return f;
}
function fitOdds(train: Protocol[], asOf: string, terms: Set<OddsTerm>) {
  const rates = categoryRates(train);
  const X = train.map((p) => oddsFeatures(p, asOf, rates, terms));
  const Y = train.map((p) => (hasToken(p) ? 1 : 0));
  const w = new Array(X[0]!.length).fill(0) as number[];
  for (let iter = 0; iter < 600; iter++) {
    const g = new Array(w.length).fill(0) as number[];
    X.forEach((x, k) => {
      const pr = 1 / (1 + Math.exp(-clamp(dot(w, x), -30, 30)));
      x.forEach((xi, i) => { g[i]! += (pr - Y[k]!) * xi; });
    });
    w.forEach((wi, i) => { w[i] = wi - 0.05 * (g[i]! / X.length + (i > 0 ? 0.02 * wi : 0)); });
  }
  return (p: Protocol) =>
    1 / (1 + Math.exp(-clamp(dot(w, oddsFeatures(p, asOf, rates, terms)), -30, 30)));
}
function oddsHeldOut(all: Protocol[], asOf: string, terms: Set<OddsTerm>) {
  const order = [...all].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const preds = new Map<string, number>();
  for (let k = 0; k < 5; k++) {
    const predict = fitOdds(order.filter((_, i) => i % 5 !== k), asOf, terms);
    for (const p of order.filter((_, i) => i % 5 === k)) preds.set(p.slug, predict(p));
  }
  const rows = order.map((p) => ({ y: hasToken(p) ? 1 : 0, pr: preds.get(p.slug)! }));
  return { brier: brierScore(rows), auc: aucScore(rows) };
}

// ---------------------------------------------------------- farm plans
const GAS_USD: Record<string, number> = {
  Ethereum: 6, Solana: 0.05, Base: 0.15, Arbitrum: 0.2, BSC: 0.3,
  Polygon: 0.05, Avalanche: 0.4, Optimism: 0.15, Linea: 0.2,
  Scroll: 0.2, Mantle: 0.1, Tron: 0.3,
};
const PLAYBOOK: Record<string, { core: string; second: string }> = {
  Dexs: { core: 'swap between two liquid pairs',
    second: 'Add a small position to a stable or blue-chip pool and leave it staked' },
  Lending: { core: 'supply a stablecoin or ETH and keep the position open',
    second: 'Borrow a small amount against the supply, hold it a few days, repay in full' },
  Derivatives: { core: 'open small perpetual positions and close them the same week',
    second: 'Post margin in a second market or a vault on the other side of the flow' },
  CDP: { core: 'deposit collateral and mint a small amount of the stablecoin',
    second: 'Repay part of the debt and redraw it, showing a full life cycle' },
  Yield: { core: 'deposit into the main vault and keep the receipt token',
    second: 'Rotate a slice into a second vault with a different strategy' },
  'Yield Aggregator': { core: 'deposit into the flagship vault and keep the receipt',
    second: 'Split a smaller deposit across two more vaults on another chain' },
  'Risk Curators': { core: 'deposit into a curated vault with a published mandate',
    second: 'Add a second curator vault so the record spans two curators' },
  'Onchain Capital Allocator': { core: 'deposit into an allocation vault, hold the share token',
    second: 'Move a slice to a second allocation as the allocator rebalances' },
  'Basis Trading': { core: 'deposit stablecoins into the basis vault',
    second: 'Roll the position at the monthly rebalance instead of withdrawing' },
  RWA: { core: 'complete the onboarding the asset requires and take a small position',
    second: 'Hold through a full distribution or reporting cycle' },
  Chain: { core: 'bridge a small amount in and transact with the native apps',
    second: 'Use a second native app each week so the history is broad' },
  Launchpad: { core: 'register for launches and take part with a small allocation',
    second: 'Hold at least one launched asset instead of selling on day one' },
  'Leveraged Farming': { core: 'open a small leveraged loop at the lowest leverage',
    second: 'Unwind and reopen once, keeping the health factor wide' },
  'Staking Pool': { core: 'stake a small amount through the pool',
    second: 'Claim and restake rewards instead of selling them' },
  Restaking: { core: 'restake a small amount of the underlying staking token',
    second: 'Pick one operator and stay with it for the whole season' },
  Privacy: { core: 'make small shielded transfers on a regular cadence',
    second: 'Use a second shielded route so the history is not a single hop' },
};
const DEFAULT_PLAY = { core: 'use the core product the way a real user would',
  second: 'Take up a second surface: governance, a vault, or a second market' };

/** Wage scenario, disclosed on the cover: $5,000 for 12 weeks. */
const POSITION_USD = 5_000;
const WEEKS = 12;
const POOL_SHARE = 0.05;      // airdrop pool as a share of launch value
const ACTIVE_SHARE = 0.35;     // share of TVL assumed actively farming
const CARRY_RATE = 0.06;      // annual cost of locked capital
const FRICTION = 0.003;       // entry/exit slippage on the position

function farmPlan(p: Protocol, valueCapped: number, odds: number) {
  const play = PLAYBOOK[p.category ?? ''] ?? DEFAULT_PLAY;
  const chain = p.chains[0] ?? 'Ethereum';
  const gas = GAS_USD[chain] ?? 0.5;
  const actions = 26;
  const gasCost = Math.max(1, Math.round(gas * actions));
  const carry = Math.round(POSITION_USD * CARRY_RATE * (WEEKS / 52));
  const friction = Math.round(POSITION_USD * FRICTION);
  const cost = gasCost + carry + friction;
  const hours = round((25 + WEEKS * 20 + 30) / 60, 1);
  const weight = POSITION_USD / Math.max(p.tvl_usd * ACTIVE_SHARE, POSITION_USD);
  const gross = Math.round(odds * valueCapped * POOL_SHARE * weight);
  const netPerHour = round((gross - cost) / hours, 2);
  const verdict = netPerHour >= 25 ? 'FARM' : netPerHour >= 5 ? 'MARGINAL' : 'SKIP';
  const chainList = p.chains.length <= 3 ? p.chains.join(', ')
    : `${p.chains.slice(0, 3).join(', ')} and ${p.chains.length - 3} more`;
  const steps = [
    `Week 0 (25 min, ~$${gasCost} gas budgeted): fresh wallet, fund $${POSITION_USD} on ${chain}, open ${p.name}'s official app, verify the name letter by letter, connect once.`,
    `Weeks 1-${WEEKS} (20 min/week): ${play.core}, twice a week, position held open; keep a dated log of amounts and transaction hashes as proof of work.`,
    `Week 1 and week 6 (15 min each): ${play.second}. Keep every position exitable in one transaction if the protocol turns.`,
    `Weeks 3 and 9 (10 min each): touch a second surface — ${p.name} runs on ${chainList} — so the record is not a single-chain, single-action history.`,
    `Monthly review (10 min): a points program, season, or tokenomics vote means keep the cadence; six quiet months means drop to one touch a month. Scenario cost $${cost} all-in (gas $${gasCost} + carry $${carry} + friction $${friction}), ${hours} hours; expected gross $${gross}, net $${netPerHour}/hour — verdict ${verdict}.`,
  ];
  return { steps, verdict, cost, hours, gross, netPerHour };
}

// ---------------------------------------------------------- build
export function buildRadar(snapshot: Snapshot): Radar {
  const all = snapshot.protocols;
  const peers = all.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const tokenizedNames = new Set(all.filter(hasToken).map((p) => p.name));
  const pretoken = all.filter((p) => !hasToken(p));
  const candidates = pretoken.filter((p) => !isExcludedForm(p, tokenizedNames));
  const excluded = pretoken.filter((p) => isExcludedForm(p, tokenizedNames));

  // Value terms: each candidate tested held-out against the size-only base.
  const baseResid = valueResiduals(peers, snapshot.as_of, new Set());
  const baseFold = medianFold(baseResid);
  const valueTerms: TermVerdict[] = [{
    term: 'log10 TVL (size curve)', held_out: `median miss x${baseFold.toFixed(2)}`,
    verdict: 'KEPT — the base every other term must beat',
  }];
  const keptValue = new Set<ValueTerm>();
  for (const term of ['growth', 'age', 'chains', 'category', 'sluglen'] as ValueTerm[]) {
    const fold = medianFold(valueResiduals(peers, snapshot.as_of, new Set([term])));
    const keep = fold < baseFold - 0.02;
    if (keep) keptValue.add(term);
    valueTerms.push({
      term: term === 'sluglen' ? 'slug length (placebo)' : term,
      held_out: `median miss x${fold.toFixed(2)}`,
      verdict: keep ? 'KEPT — lowers held-out miss'
        : term === 'sluglen' ? 'REJECTED — placebo, as it should be'
        : 'DROPPED — does not lower held-out miss',
    });
  }
  const finalResid = valueResiduals(peers, snapshot.as_of, keptValue);
  const predictValue = fitValue(peers, snapshot.as_of, keptValue);
  const cap = Math.round(percentile(peers.map((p) => p.mcap_usd!), 0.9));
  const baselineErrs = (() => {
    const order = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
    const errs: number[] = [];
    for (let k = 0; k < 5; k++) {
      const train = order.filter((_, i) => i % 5 !== k);
      const ratio = median(train.map((p) => Math.min(p.mcap_usd! / p.tvl_usd, 3)));
      for (const p of order.filter((_, i) => i % 5 === k)) {
        errs.push(Math.log10(p.mcap_usd!) - Math.log10(ratio * p.tvl_usd));
      }
    }
    return errs;
  })();
  const baselineFold = medianFold(baselineErrs);

  // Odds terms: chosen by held-out Brier against the age+catrate pair.
  const oddsPairs: [string, Set<OddsTerm>][] = [
    ['years tokenless + category tokenised share', new Set(['age', 'catrate'])],
    ['+ size', new Set(['age', 'catrate', 'size'])],
    ['+ 7d growth', new Set(['age', 'catrate', 'growth'])],
    ['+ chain count', new Set(['age', 'catrate', 'chains'])],
    ['+ slug length (placebo)', new Set(['age', 'catrate', 'sluglen'])],
  ];
  const oddsResults = oddsPairs.map(([label, terms]) =>
    ({ label, terms, ...oddsHeldOut(all, snapshot.as_of, terms) }));
  const bestOdds = oddsResults.reduce((a, b) => (b.brier < a.brier ? b : a));
  const oddsTerms: TermVerdict[] = oddsResults.map((r) => ({
    term: r.label,
    held_out: `Brier ${r.brier.toFixed(4)} · AUC ${r.auc.toFixed(3)}`,
    verdict: r === bestOdds ? 'KEPT — lowest held-out Brier'
      : r.label.includes('placebo') ? 'REJECTED — placebo adds nothing'
      : 'DROPPED — higher held-out Brier',
  }));
  const predictOdds = fitOdds(all, snapshot.as_of, bestOdds.terms);
  const baseRate = all.filter(hasToken).length / all.length;
  const baselineBrier = baseRate * (1 - baseRate) ** 2
    + (1 - baseRate) * baseRate ** 2;

  const watch = new Set(snapshot.watchlist);
  const scored: Scored[] = candidates.map((p) => {
    const valueIf = Math.round(10 ** predictValue(p));
    const capped = Math.min(valueIf, cap);
    const odds = clamp(predictOdds(p), 0.02, 0.95);
    const implied = Math.max(1, Math.round(capped * odds));
    const farm = farmPlan(p, capped, odds);
    const nearest = [...peers]
      .sort((a, b) => Math.abs(Math.log10(a.tvl_usd) - Math.log10(p.tvl_usd))
        - Math.abs(Math.log10(b.tvl_usd) - Math.log10(p.tvl_usd)))
      .slice(0, 3)
      .map((q) => ({
        name: q.name, tvl_usd: q.tvl_usd, mcap_usd: q.mcap_usd!,
        fold_miss: round(10 ** Math.abs(Math.log10(q.mcap_usd!)
          - predictValue(q)), 2),
      }));
    return {
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at,
      age_years: ageYears(p, snapshot.as_of) === null ? null
        : round(ageYears(p, snapshot.as_of)!, 1),
      watchlist: watch.has(p.slug), product_form: isProductForm(p),
      value_if_launch_usd: valueIf, value_capped_usd: capped,
      launch_odds_pct: round(odds * 100, 1), implied_value_usd: implied,
      range_low_usd: Math.round(implied / 10 ** 0.5),
      range_high_usd: Math.round(implied * 10 ** 0.5),
      farm_steps: farm.steps, farm_verdict: farm.verdict,
      farm_cost_usd: farm.cost, farm_hours: farm.hours,
      farm_expected_gross_usd: farm.gross,
      farm_net_per_hour_usd: farm.netPerHour,
      peers: nearest,
    };
  });
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd
    || (a.slug < b.slug ? -1 : 1));
  const rows = scored.map((r, i) => ({ ...r, rank: i + 1 }));

  const giants = [...excluded].sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 5).map((p) => p.name);
  const evidence: Evidence = {
    accounting: {
      total: all.length, tokenized: all.length - pretoken.length,
      excluded_forms: excluded.length, ranked: rows.length,
      watchlist_covered: rows.filter((r) => r.watchlist).length,
      watchlist_size: snapshot.watchlist.length,
      never_ranked_giants: giants,
    },
    value: {
      peers: peers.length,
      median_fold: round(medianFold(finalResid), 2),
      rmse_log10: round(Math.sqrt(
        finalResid.reduce((s, r) => s + r * r, 0) / finalResid.length), 3),
      baseline_median_fold: round(baselineFold, 2),
      coverage_half_log: round(
        finalResid.filter((r) => Math.abs(r) <= 0.5).length / finalResid.length, 3),
      coverage_one_log: round(
        finalResid.filter((r) => Math.abs(r) <= 1).length / finalResid.length, 3),
      baseline_coverage_half_log: round(
        baselineErrs.filter((r) => Math.abs(r) <= 0.5).length / baselineErrs.length, 3),
      baseline_coverage_one_log: round(
        baselineErrs.filter((r) => Math.abs(r) <= 1).length / baselineErrs.length, 3),
      cap_usd: cap,
      cap_basis: '90th percentile of traded-peer market caps',
      terms: valueTerms,
    },
    odds: {
      n: all.length, brier: round(bestOdds.brier, 4),
      baseline_brier: round(baselineBrier, 4), auc: round(bestOdds.auc, 3),
      terms: oddsTerms,
    },
    farm: {
      scenario: `$${POSITION_USD.toLocaleString('en-US')} position, ${WEEKS} weeks, `
        + `${POOL_SHARE * 100}% pool, carry ${CARRY_RATE * 100}%/yr charged, `
        + 'FARM bar $25/h net',
      farm_count: rows.filter((r) => r.farm_verdict === 'FARM').length,
      marginal_count: rows.filter((r) => r.farm_verdict === 'MARGINAL').length,
      skip_count: rows.filter((r) => r.farm_verdict === 'SKIP').length,
      never_farm: [...rows].sort((a, b) =>
        a.farm_net_per_hour_usd - b.farm_net_per_hour_usd)
        .slice(0, 5).map((r) => ({ rank: r.rank, name: r.name,
          net_per_hour: r.farm_net_per_hour_usd })),
    },
    correlation_note: 'Value and odds share the age/size record, so the '
      + 'product V x p is not two independent draws; the printed range '
      + '(implied / 3.16 to implied x 3.16, the held-out half-log band) '
      + 'is the honest width, not a confidence interval.',
  };
  return { as_of: snapshot.as_of,
    source: snapshot.source.replace(/https?:\/\/\S+/g, '').trim(),
    floor_usd: snapshot.floor_usd, evidence, rows };
}

/** The gate's board rules, checked locally before anything is written. */
export function boardIssue(
  board: { slug: string; rank: number; implied_value_usd: number; farm_steps: string[] }[],
  snapshot: Snapshot,
): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board holds ${board.length} rows, outside 100..4000`;
  }
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) {
    const row = byRank[i]!;
    if (row.rank !== i + 1) return `ranks are not exactly 1..N at ${row.rank}`;
    if (!slugs.has(row.slug)) return `row ${row.rank} names unknown ${row.slug}`;
    if (seen.has(row.slug)) return `${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `row ${row.rank} has a bad implied value`;
    }
    if (row.implied_value_usd > previous) return `implied value rises at rank ${row.rank}`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.rank} holds ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.rank} farm step of ${len} chars`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} missing from board`;
  }
  return null;
}

export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar).replace(/<\//g, '<\\/')};\n`;
}
