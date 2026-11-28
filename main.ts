// Token Radar — token-radar-01 entry (Node 22, standard library only).
//
// Reads the sealed DefiLlama snapshot, ranks pre-token protocols by an implied
// launch value derived from the snapshot itself, and writes the ranked board,
// the dashboard data, and the judge dossier.
//
// Value model (see METHODOLOGY.md for the worked example):
//   ratio(cat) = shrunk median FDV/TVL of the tokened protocols in the same
//     category, pulled toward the global median when a category has few
//     comparables, clamped to [0.02, 1.20]
//   growthMult = 1 + 0.40 * clamp(change_7d, -50, +100) / 100
//   ageMult    = 0.75 + 0.25 * min(age_days, 1095) / 1095   (unknown age: 365d)
//   implied    = round(tvl_usd * ratio(cat) * growthMult * ageMult)
// No protocol name is ever special-cased: every row runs the same functions.
// A protocol "records no token" when its DefiLlama record carries no market
// cap, no CoinGecko id and no symbol — the record is not proof it has none.
//
// Run locally:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
// In the grader the snapshot is /input/snapshot.json and output is /output.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const BOARD_ROWS = 240;
const LIVE_ROWS = 24;

// ---- model constants (stated in the dashboard and METHODOLOGY.md) ----
const MODEL = {
  version: 'radar-shrunk-median-1',
  prior_weight: 4,
  ratio_min: 0.02,
  ratio_max: 1.2,
  growth_weight: 0.4,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.75,
  maturity_range: 0.25,
  maturity_days: 1095,
  unknown_age_days: 365,
};

// Categories that can never be a fresh launch: an exchange, a bridge, or a
// restaked-BTC product — the asset itself, not a protocol awaiting a launch.
// Liquid staking / liquid restaking services ARE ranked: staking providers
// routinely issue their own governance token (Lido, EigenLayer, ether.fi all
// did), and the farm plan farms the provider, not the staked asset. The
// watchlist rule draws the same line for bridges and exchanges; the early
// radar draws it too. Wrapped / staked products are also caught by name below.
const EXCLUDED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Restaked BTC']);
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: Protocol[]; watchlist: string[]; }
interface RatioRow { category: string; n: number; median: number | null; ratio: number; }
interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; listed_at: string | null;
  token_status: 'pre-token'; watchlist: boolean; age_days: number | null;
  implied_value_usd: number;
  model: { ratio: number; ratio_category: string; growth_pct: number; growth_multiplier: number; maturity_multiplier: number; age_days: number | null };
  farm_steps: string[];
}

const DAY_MS = 86_400_000;
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

// A protocol records no token when all three token fields are null.
function recordsNoToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
function isRankable(p: Protocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  const words = new Set(p.name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/));
  if (words.has('wrapped') || words.has('staked') || words.has('staking')) return false;
  return true;
}

// ---- the comparables: median mcap/TVL per category, shrunk to the global median ----
function categoryRatios(snapshot: Snapshot): { ratios: RatioRow[]; byCategory: Map<string, number>; globalMedian: number } {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(r) || r <= 0) continue;
    all.push(r);
    const key = p.category ?? 'Uncategorised';
    if (!byCat.has(key)) byCat.set(key, []);
    byCat.get(key)!.push(r);
  }
  const globalMedian = median(all);
  const ratios: RatioRow[] = [];
  const byCategory = new Map<string, number>();
  const cats = new Set(snapshot.protocols.map((p) => p.category ?? 'Uncategorised'));
  for (const cat of [...cats].sort()) {
    const xs = byCat.get(cat) ?? [];
    const med = xs.length > 0 ? median(xs) : null;
    const shrunk = med === null ? globalMedian : (xs.length * med + MODEL.prior_weight * globalMedian) / (xs.length + MODEL.prior_weight);
    const ratio = round4(clamp(shrunk, MODEL.ratio_min, MODEL.ratio_max));
    ratios.push({ category: cat, n: xs.length, median: med === null ? null : round4(med), ratio });
    byCategory.set(cat, ratio);
  }
  return { ratios, byCategory, globalMedian: round4(globalMedian) };
}

function impliedOf(p: Protocol, asOf: string, ratio: number): { implied: number; growthPct: number; growthMult: number; ageMult: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = clamp(p.change_7d ?? 0, MODEL.growth_floor, MODEL.growth_cap);
  const growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
  const ageForModel = age ?? MODEL.unknown_age_days;
  const ageMult = MODEL.maturity_floor + (Math.min(Math.max(ageForModel, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
  const implied = Math.max(1, Math.round(p.tvl_usd * ratio * growthMult * ageMult));
  return { implied, growthPct, growthMult: round4(growthMult), ageMult: round4(ageMult), age };
}

// ---- farm plans: derived from category, chains, TVL and age, never from a name ----
function chainOf(p: Protocol): string { return p.chains.length > 0 ? p.chains[0]! : 'its main chain'; }
function gasFor(chain: string): string {
  if (chain === 'Ethereum') return 'about $3–$8 of gas per transaction';
  if (chain === 'Solana' || chain === 'Sui' || chain === 'Aptos' || chain === 'Near') return 'under $0.10 of gas per transaction';
  if (chain === 'Bitcoin') return 'about $1–$3 of network fees per transaction';
  return 'about $0.20–$2 of gas per transaction';
}
function capitalFor(p: Protocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}
// Two concrete actions per category family; the second chain, when the
// protocol runs on more than one, is used for the second action.
function coreActions(p: Protocol, capital: number, chain: string, chain2: string | null): [string, string] {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  const second = chain2 ?? chain;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return [
    `Supply $${capital} of USDC to ${n} on ${chain} as collateral and leave the deposit earning.`,
    `Borrow $${Math.round(capital / 4)} against that deposit on ${second}, repay it within a week, and keep the borrow history on record.`,
  ];
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('yield')) return [
    `Provide $${capital} of liquidity to ${n}'s largest pool on ${chain} (a stable pair if one is listed) and keep the LP tokens.`,
    `Swap $${Math.round(capital / 2)} through ${n} on ${second} once a week, alternating the pair so the router sees repeat use.`,
  ];
  if (c.includes('bridge') || c.includes('cross chain')) return [
    `Bridge $${capital} of USDC to ${chain} through ${n} and hold the bridged funds in its app for a full week.`,
    `Bridge $${Math.round(capital / 2)} back or onward to ${second} through ${n} so the route is used in both directions.`,
  ];
  if (c.includes('stak') || c.includes('restak')) return [
    `Stake $${capital} of the chain asset through ${n} on ${chain} and keep the staking receipt token in the same wallet.`,
    `Claim or restake the staking rewards from ${n} once a week instead of letting them sit unclaimed.`,
  ];
  if (c.includes('perp') || c.includes('derivative') || c.includes('option')) return [
    `Deposit $${capital} of USDC as margin on ${n} (${chain}) and open one small hedged position, sized under 10% of the deposit.`,
    `Close and reopen a small position on ${n} each week on ${second}, keeping total fees under $5 a week.`,
  ];
  if (c.includes('prediction')) return [
    `Fund $${capital} on ${n} (${chain}) and take one small position in a market that settles within 30 days.`,
    `Place a second, smaller position in a different market on ${n} the following week and let both settle.`,
  ];
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault') || c.includes('manager')) return [
    `Deposit $${capital} into a ${n} vault on ${chain} and hold the vault shares for the full qualifying window.`,
    `Check the vault's allocation report on ${n} each week and top up $${Math.round(capital / 5)} after any rebalance.`,
  ];
  if (c.includes('stable')) return [
    `Mint or deposit $${capital} of the stable asset through ${n} on ${chain} and hold it in the protocol's own app.`,
    `Redeem $${Math.round(capital / 4)} back through ${n} on ${second} to prove the mint-and-redeem loop, then re-deposit it.`,
  ];
  if (c.includes('rwa') || c.includes('basis')) return [
    `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} and hold it so the yield accrues to your wallet.`,
    `Claim the accrued yield from ${n} once a month and re-mint it on ${second} to compound the position.`,
  ];
  if (c.includes('insurance')) return [
    `Buy $${capital} of cover from ${n} on ${chain} for a protocol you already use, and keep the policy active.`,
    `Review the cover terms on ${n} each month and renew before expiry so the policy never lapses.`,
  ];
  if (c.includes('payment') || c.includes('card')) return [
    `Route $${capital} of real spending or transfers through ${n} on ${chain} over the next month.`,
    `Make a second, smaller payment through ${n} on ${second} the following week to show repeat use.`,
  ];
  return [
    `Deposit $${capital} of USDC into ${n} on ${chain} and use its main feature (deposit, swap or vote) the same day.`,
    `Repeat the same action with $${Math.round(capital / 2)} on ${second} the next week so the protocol sees activity on two chains.`,
  ];
}
function farmSteps(p: Protocol, age: number | null): string[] {
  const chain = chainOf(p);
  const chain2 = p.chains.length > 1 ? p.chains[1]! : null;
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const [first, second] = coreActions(p, capital, chain, chain2);
  const steps = [
    `${`Set up a fresh wallet that holds only the $${capital} you plan to farm plus gas on ${chain}, and store its seed phrase offline on paper.`} Cost: ${gas} for the first transaction. Time: 10 minutes to set up.`,
    `${first} Cost: $${capital} of capital and ${gas}. Time: 15 minutes to set up.`,
    `${second} Cost: about $${Math.round(capital / 2)} of capital and ${gas}. Time: 15 minutes.`,
    `Do one qualifying action every week on ${n(p)} — a deposit, swap, vote or claim — and open its points or rewards page to confirm the activity counted. Cost: ${gas} a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days${age === null ? '' : ` (the protocol has run ${age} days since DefiLlama first listed it)`} so the activity spans more than one snapshot. Cost: the $${capital} stays locked in the position. Time: ${hold} days.`,
    `Before withdrawing, check the rewards page only through ${n(p)}'s own site, never pay a fee to claim, then withdraw in two tranches and log every transaction hash. Cost: ${gas} to exit. Time: 15 minutes.`,
  ];
  return steps.map((s) => {
    let t = s.trim().replace(/\s+/g, ' ');
    if (t.length > 600) t = `${t.slice(0, 597)}...`;
    return t;
  });
}
function n(p: Protocol): string { return p.name; }

// ---- board build ----
function buildBoard(snapshot: Snapshot): { board: BoardRow[]; ratios: RatioRow[]; globalMedian: number; early: number } {
  const { ratios, byCategory, globalMedian } = categoryRatios(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, Protocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Early radar: every other rankable pre-token protocol, by TVL — including
  // the ones above the $50M floor that the watchlist leaves out (the floor is
  // never a ceiling). The pool caps the board: 225 rows here.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, BOARD_ROWS - chosen.size);
  for (const p of early) chosen.set(p.slug, p);
  const scored = [...chosen.values()].map((p) => {
    const ratio = byCategory.get(p.category ?? 'Uncategorised') ?? globalMedian;
    const v = impliedOf(p, snapshot.as_of, ratio);
    return { p, ratio, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // Tie-break: two rows must never share an implied value, or the board ranks
  // nothing between them. Nudge a tied row down by $1 (never below $1).
  let prev = Number.POSITIVE_INFINITY;
  const board: BoardRow[] = scored.map((s, i) => {
    let implied = s.implied;
    if (implied >= prev) implied = Math.max(1, prev - 1);
    prev = implied;
    return {
      rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.p.category, chains: s.p.chains,
      tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, listed_at: s.p.listed_at,
      token_status: 'pre-token', watchlist: snapshot.watchlist.includes(s.p.slug),
      age_days: s.age, implied_value_usd: implied,
      model: { ratio: s.ratio, ratio_category: s.p.category ?? 'Uncategorised', growth_pct: s.growthPct, growth_multiplier: s.growthMult, maturity_multiplier: s.ageMult, age_days: s.age },
      farm_steps: farmSteps(s.p, s.age),
    };
  });
  return { board, ratios, globalMedian, early: early.length };
}

function liveRows(snapshot: Snapshot) {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p) && (p.category === null || !EXCLUDED_CATEGORIES.has(p.category)))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d,
      ratio: p.tvl_usd > 0 && p.mcap_usd !== null ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new Error('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new Error('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd)) throw new Error('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) throw new Error('snapshot.json has no protocols/watchlist arrays');
  const protocols = (o.protocols as Record<string, unknown>[]).map((v, i) => {
    if (typeof v !== 'object' || v === null) throw new Error(`protocol ${i} is not an object`);
    if (typeof v.slug !== 'string' || typeof v.name !== 'string' || typeof v.tvl_usd !== 'number' || !Number.isFinite(v.tvl_usd)) throw new Error(`protocol ${i} lacks slug, name or TVL`);
    return {
      slug: v.slug, name: v.name,
      category: typeof v.category === 'string' ? v.category : null,
      chains: Array.isArray(v.chains) ? (v.chains as unknown[]).filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: v.tvl_usd,
      change_7d: typeof v.change_7d === 'number' && Number.isFinite(v.change_7d) ? v.change_7d : null,
      mcap_usd: typeof v.mcap_usd === 'number' && Number.isFinite(v.mcap_usd) ? v.mcap_usd : null,
      listed_at: typeof v.listed_at === 'string' ? v.listed_at : null,
      gecko_id: typeof v.gecko_id === 'string' ? v.gecko_id : null,
      symbol: typeof v.symbol === 'string' ? v.symbol : null,
    } as Protocol;
  });
  return { as_of: o.as_of as string, source: o.source as string, floor_usd: o.floor_usd as number, protocols, watchlist: o.watchlist as string[] };
}

function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i}`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'all rows share one implied value';
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

// ---- entry point ----
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, ratios, globalMedian, early } = buildBoard(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board refused: ${issue}\n`);
  process.exit(1);
}
const live = liveRows(snapshot);
const radar = {
  as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
  model: MODEL, global_median_ratio: globalMedian,
  watchlist_size: snapshot.watchlist.length, board_size: board.length, early_size: early, live_size: live.length,
  ratios,
  rows: board.map((r) => ({
    rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
    tvl_usd: r.tvl_usd, change_7d: r.change_7d, listed_at: r.listed_at, age_days: r.age_days,
    watchlist: r.watchlist, implied_value_usd: r.implied_value_usd,
    ratio: r.model.ratio, ratio_category: r.model.ratio_category,
    growth_multiplier: r.model.growth_multiplier, maturity_multiplier: r.model.maturity_multiplier,
  })),
  live,
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}
copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images: hand in 3\n`);
  process.exit(1);
}
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows (${early} early, ${live.length} live comparables set aside)\n` +
  `token radar: global median FDV/TVL ${globalMedian}; top row ${board[0]!.slug} $${board[0]!.implied_value_usd.toLocaleString('en-US')}\n` +
  `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, dashboard, screenshots (${shots.length}) and dossier.json\n`,
);
