// Unit tests for the gate-facing formulas in lib/model.ts.
// Run: node --test tests/   (Node 22.18+, standard library only)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardIssue, dataScript, isExcludedForm, parseSnapshot }
  from '../lib/model.ts';
import type { Protocol, Radar, Snapshot } from '../lib/model.ts';

const proto = (slug: string, name: string, extra: Partial<Protocol> = {}): Protocol => ({
  slug, name, category: 'Dexs', chains: ['Ethereum'], tvl_usd: 60_000_000,
  change_7d: 1, mcap_usd: null, listed_at: '2023-01-01',
  gecko_id: null, symbol: null, ...extra,
});
const snap = (protocols: Protocol[], watchlist: string[]): Snapshot => ({
  as_of: '2026-11-14', source: 'test', floor_usd: 50_000_000,
  protocols, watchlist,
});
const step = 'Do the concrete thing for twenty minutes and log the hash.';
const row = (slug: string, rank: number, value: number) => ({
  slug, rank, implied_value_usd: value,
  farm_steps: [step, step, step, step, step],
});

test('parseSnapshot rejects a snapshot without protocols', () => {
  assert.throws(() => parseSnapshot('{"as_of":"2026-11-14"}'), /protocols/);
  const ok = parseSnapshot(JSON.stringify(snap([proto('a', 'A')], ['a'])));
  assert.equal(ok.protocols.length, 1);
});

test('isExcludedForm separates traded forms from pre-token protocols', () => {
  const traded = new Set(['Acme']);
  assert.equal(isExcludedForm(proto('w', 'Wrapped Acme'), traded), true);
  assert.equal(isExcludedForm(proto('b', 'Binance Earn'), traded), true);
  assert.equal(isExcludedForm(proto('v', 'Acme V2'), traded), true);
  assert.equal(isExcludedForm(proto('c', 'Bridgey', { category: 'Bridge' }), traded), true);
  assert.equal(isExcludedForm(proto('p', 'Plain Protocol'), traded), false);
  // A versioned name whose base does not trade is not excluded by that rule.
  assert.equal(isExcludedForm(proto('q', 'Quiet V2'), traded), false);
});

test('boardIssue enforces ranks, order, watchlist and farm steps', () => {
  const protocols = Array.from({ length: 120 }, (_, i) => proto(`p${i}`, `P${i}`));
  const board = protocols.map((p, i) => row(p.slug, i + 1, 1_000_000 - i));
  assert.equal(boardIssue(board, snap(protocols, ['p0', 'p119'])), null);
  // Watchlist slug missing from the board is refused by name.
  assert.match(boardIssue(board.slice(0, 119), snap(protocols, ['p119'])) ?? '',
    /watchlist protocol p119 missing/);
  // Implied value rising with rank breaks the ranking claim.
  const rising = board.map((r) => ({ ...r }));
  rising[5] = { ...rising[5]!, implied_value_usd: 2_000_000 };
  assert.match(boardIssue(rising, snap(protocols, [])) ?? '', /rises at rank 6/);
  // Farm steps outside 3..12 are refused.
  const thin = board.map((r) => ({ ...r }));
  thin[0] = { ...thin[0]!, farm_steps: [step] };
  assert.match(boardIssue(thin, snap(protocols, [])) ?? '', /1 farm steps/);
});

test('dataScript escapes closing tags for inline embedding', () => {
  const radar = { rows: [{ name: 'x</script>' }] } as unknown as Radar;
  assert.ok(!dataScript(radar).includes('</script>'));
});
