// LaunchScope radar-4 model: price every protocol that records no token yet from the
// snapshot's own live-token peers, audit the exclusion set line by line, cost every
// farm plan, and turn the ranking into a decision with a net-EV verdict per row.
//
// Everything derives from /input/snapshot.json alone: no hardcoded protocol names in
// the value model, no clock, no randomness — two runs write the same bytes.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface PlanStep {
  text: string;
  cost_usd: number;
  hours: number;
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  years_listed: number | null;
  watchlist: boolean;
  recovery: string | null;
  implied_value_usd: number;
  band_lo_usd: number;
  band_hi_usd: number;
  multiple: number;
  size_multiple: number;
  size_implied_usd: number;
  growth_factor: number;
  maturity_factor: number;
  breadth_factor: number;
  tilt_factor: number;
  momentum: string;
  confidence: number;
  peers_n: number;
  verdict: string;
  gross_ev_usd: number;
  verdict_cost_usd: number;
  net_ev_usd: number;
  plan_cost_usd: number;
  plan_hours: number;
  position_usd: number;
  plan_chain: string;
  farm_steps: string[];
  step_costs: number[];
  flags: string[];
  radar_score: number;
}

export interface RadarData {
  meta: {
    as_of: string;
    floor_usd: number;
    protocols_seen: number;
    ranked: number;
    watchlist: number;
    live_set_aside: number;
    total_implied_usd: number;
    worth_it: number;
    marginal: number;
    skip: number;
    top_mover: { name: string; change_7d: number } | null;
    global_multiple: number;
  };
  scenario: { pool_share: number; share_weight: number; wage_usd: number; capital_drag: number };
  categories: { category: string; peers_n: number; multiple: number; band_lo: number; band_hi: number; ranked: number }[];
  rows: Row[];
  live: { name: string; symbol: string; category: string; tvl_usd: number; mcap_usd: number; multiple: number }[];
}

/** Parse and lightly validate the sealed snapshot text. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return raw;
}

/** A protocol records a token when any of the three token fields is present. */
export function recordsToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}

// ------------------------------------------------------------ inclusion audit
//
// The watchlist's own rule is applied first (categories, wrapped/staked words,
// exchange names, version markers). The audit then re-opens three of its blanket
// cuts where the snapshot's own fields say the cut was too broad, and adds two cuts
// of its own where the blanket rule let a product through:
//
//   recovered  a versioned deployment (name ends V2, V3, 2.0 ...) whose whole family
//              records no token: a version marker names a deployment of a pre-token
//              protocol, not a product of a trading token. Where a sibling records
//              the family token, the deployment stays excluded.
//   recovered  an independent bridge (category Bridge) that is not a wrapped-asset
//              product: bridges are protocols of their own and the snapshot prices
//              live bridge peers; the wrapped BTC / stablecoin wrappers inside the
//              category stay excluded by the wrapped-asset rule below.
//   recovered  a canonical bridge whose ecosystem records no token anywhere in the
//              snapshot: DefiLlama tracks the bridge as that ecosystem's own entry,
//              so it is ranked as the ecosystem's pre-token entry and flagged as such.
//   added cut  wrapped-asset names the word rule misses (…BTC, USDT0, wTAO, Unit,
//              FAssets, "… Bitcoin"): a wrapped form of a token that already trades.
//   added cut  the family rule: any protocol whose family name (first word, version
//              and bridge suffixes stripped) is shared by a protocol that records a
//              token is a product of that family and is not ranked. "Records" counts
//              a bare symbol too: DefiLlama attaches the parent token's symbol to
//              product entries (Aster's products carry ASTER with no price yet), so
//              a symbol-bearing sibling marks the family as launched. One exception,
//              forced by the data itself: a slug the house put on its own watchlist
//              is never cut by this rule — the house judged that family pre-token
//              (Mezo Earn is listed although Mezo Bridge carries the MEZO symbol),
//              and the watchlist is a floor the board must cover, never a ceiling.

const EXCHANGE_HEADS = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const STAKING_CATEGORIES = new Set(['Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_ASSET = /(btc|usdt0|wtao)$/i;
const WRAPPED_BRANDS = new Set(['wrapped', 'unit', 'fassets']);

/** The family key of a name: version and bridge suffixes stripped, first word, lower case. */
export function familyKey(name: string): string {
  const base = name.replace(VERSION_SUFFIX, '').replace(/\s*(bridge|gateway|txbridge)$/i, '').trim().toLowerCase();
  return base.split(/\s+/)[0] ?? base;
}

export interface Audit {
  /** slug -> why it is not ranked (records a token, or a product of one). */
  excluded: Map<string, string>;
  /** slug -> which recovery brought it back onto the board. */
  recovered: Map<string, string>;
  /** families (familyKey) that record a token somewhere in the snapshot. */
  tokenFamilies: Set<string>;
}

export function auditInclusion(snapshot: Snapshot): Audit {
  const watchlist = new Set(snapshot.watchlist);
  const tokenFamilies = new Set<string>();
  for (const p of snapshot.protocols) {
    if (recordsToken(p)) tokenFamilies.add(familyKey(p.name));
  }
  const excluded = new Map<string, string>();
  const recovered = new Map<string, string>();
  for (const p of snapshot.protocols) {
    if (recordsToken(p)) {
      excluded.set(p.slug, 'records a token already');
      continue;
    }
    const name = p.name;
    const category = p.category ?? '';
    if (category === 'CEX') {
      excluded.set(p.slug, 'an exchange balance tracker, not a protocol');
      continue;
    }
    if (STAKING_CATEGORIES.has(category)) {
      excluded.set(p.slug, 'a staking derivative of a token that trades');
      continue;
    }
    if (PRODUCT_WORD.test(name)) {
      excluded.set(p.slug, 'a wrapped or staked product by name');
      continue;
    }
    if (EXCHANGE_HEADS.some((h) => name.startsWith(h))) {
      excluded.set(p.slug, 'an exchange-issued product');
      continue;
    }
    if (WRAPPED_ASSET.test(name.trim()) || WRAPPED_BRANDS.has(name.trim().toLowerCase()) || name.includes(' Bitcoin')) {
      excluded.set(p.slug, 'a wrapped form of a token that trades');
      continue;
    }
    if (tokenFamilies.has(familyKey(name)) && !watchlist.has(p.slug)) {
      excluded.set(p.slug, 'a product of a family whose token records already');
      continue;
    }
    if (VERSION_SUFFIX.test(name)) {
      recovered.set(p.slug, 'versioned deployment of a tokenless family');
      continue;
    }
    if (category === 'Bridge') {
      recovered.set(p.slug, 'independent bridge, not a wrapped-asset product');
      continue;
    }
    if (category === 'Canonical Bridge') {
      recovered.set(p.slug, 'canonical bridge of a tokenless ecosystem');
      continue;
    }
  }
  return { excluded, recovered, tokenFamilies };
}

// ------------------------------------------------------------ peer statistics

export interface PeerStats {
  n: number;
  median: number;
  p25: number;
  p75: number;
  dispersion: number;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
  return sorted[at]!;
}

/** Raw mcap/TVL statistics of one ratio list. */
export function ratioStats(ratios: number[]): PeerStats {
  const s = [...ratios].sort((a, b) => a - b);
  const median = quantile(s, 0.5);
  const p25 = quantile(s, 0.25);
  const p75 = quantile(s, 0.75);
  return { n: s.length, median, p25, p75, dispersion: median > 0 ? (p75 - p25) / median : 0 };
}

const MULT_FLOOR = 0.03;
const MULT_CAP = 2.5;

/** Shrink a category's raw stats toward the global pool by peer count, then clamp. */
export function shrinkStats(raw: PeerStats, global: PeerStats): PeerStats {
  if (raw.n === 0) return { ...global };
  const w = raw.n / (raw.n + 6);
  const mix = (a: number, b: number) => w * a + (1 - w) * b;
  let median = Math.min(MULT_CAP, Math.max(MULT_FLOOR, mix(raw.median, global.median)));
  let p25 = Math.min(median, Math.max(0.02, mix(raw.p25, global.p25)));
  let p75 = Math.max(median, Math.min(4, mix(raw.p75, global.p75)));
  return { n: raw.n, median, p25, p75, dispersion: raw.dispersion };
}

/** Least-squares fit of log10(mcap/TVL) on log10(TVL) over the live peers. */
export function sizeCurve(peers: Protocol[]): { a: number; b: number } {
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of peers) {
    const x = Math.log10(p.tvl_usd);
    const y = Math.log10(p.mcap_usd! / p.tvl_usd);
    n += 1;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const denom = n * sxx - sx * sx;
  const b = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  const a = (sy - b * sx) / n;
  return { a, b };
}

/** The size-adjusted multiple at one TVL: what the live market pays per TVL dollar at that size. */
export function sizeMultiple(curve: { a: number; b: number }, tvl: number): number {
  const m = Math.pow(10, curve.a + curve.b * Math.log10(Math.max(tvl, 1)));
  return Math.min(MULT_CAP, Math.max(MULT_FLOOR, m));
}

// ------------------------------------------------------------ model factors

/** Momentum classes on the 7-day TVL change, in per cent. */
export function momentumClass(change: number | null): string {
  if (change === null) return 'unreported';
  if (change >= 25) return 'surging';
  if (change >= 8) return 'rising';
  if (change >= -3) return 'steady';
  if (change >= -15) return 'cooling';
  return 'falling';
}

/**
 * Growth factor: rises earn credit that peaks near +30% and then decays (a vertical
 * week is froth, not footing); falls bite harder per point than rises credit.
 */
export function growthFactor(change: number | null): number {
  if (change === null) return 1;
  const g = Math.min(120, Math.max(-60, change));
  if (g >= 0) {
    const peak = 1 + 0.3 * (1 - Math.exp(-30 / 25)); // the credit a +30% week earns
    if (g <= 30) return 1 + 0.3 * (1 - Math.exp(-g / 25));
    return peak - 0.11 * ((g - 30) / 90); // past +30% the week reads as froth and decays
  }
  return 1 + 0.8 * (g / 100);
}

/** Maturity factor: years a protocol has run with no token, saturating near four years. */
export function maturityFactor(years: number | null): number {
  if (years === null) return 0.92;
  return 0.85 + 0.3 * (1 - Math.exp(-Math.max(0, years) / 1.8));
}

/** Breadth factor: +3% per extra chain, capped at five extra chains. */
export function breadthFactor(chains: string[]): number {
  return 1 + 0.03 * Math.min(5, Math.max(0, chains.length - 1));
}

/** Whole years and fraction between a listing day and the snapshot day. */
export function yearsListed(listedAt: string | null, asOf: string): number | null {
  if (listedAt === null) return null;
  const from = Date.parse(`${listedAt}T00:00:00Z`);
  const to = Date.parse(`${asOf}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.max(0, (to - from) / (365.25 * 24 * 3600 * 1000));
}

/** Deterministic whole-dollar formatting with thousands separators (no locale). */
export function fmtUsd(n: number): string {
  const whole = Math.round(n);
  const digits = String(Math.abs(whole));
  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return `${whole < 0 ? '-$' : '$'}${out}`;
}

// ------------------------------------------------------------ farm plans

/** Gas per transaction in whole dollars, by chain as the snapshot names it. */
const GAS_USD: Record<string, number> = {
  Ethereum: 6, Bitcoin: 4, Solana: 0.05, Binance: 0.3, Base: 0.25, Arbitrum: 0.35,
  Optimism: 0.3, Polygon: 0.05, Avalanche: 0.4, Tron: 1.2, Sui: 0.1, Aptos: 0.1,
  Near: 0.05, Cosmos: 0.1, Mantle: 0.2, Linea: 0.3, Scroll: 0.3, 'zkSync Era': 0.25,
  Starknet: 0.2, 'Hyperliquid L1': 0.05, Berachain: 0.2, Sonic: 0.05, Monad: 0.05,
  TON: 0.05, Flare: 0.05, Bittensor: 0.1, Cardano: 0.25, Ripple: 0.05, Zircuit: 0.2,
};

/** The cheapest chain a protocol runs on is the route a farmer would actually take. */
export function planRoute(chains: string[]): { chain: string; gas: number } {
  let best = { chain: chains[0] ?? 'Ethereum', gas: GAS_USD[chains[0] ?? 'Ethereum'] ?? 0.5 };
  for (const chain of chains) {
    const gas = GAS_USD[chain] ?? 0.5;
    if (gas < best.gas) best = { chain, gas };
  }
  return best;
}

type Family = 'dex' | 'lending' | 'cdp' | 'yield' | 'deriv' | 'bridge' | 'privacy' | 'rwa' | 'launchpad' | 'chain' | 'generic';

function familyOf(category: string): Family {
  switch (category) {
    case 'Dexs': return 'dex';
    case 'Lending': return 'lending';
    case 'CDP': return 'cdp';
    case 'Derivatives': case 'Options': case 'Options Vault': case 'Prediction Market': return 'deriv';
    case 'Bridge': case 'Canonical Bridge': case 'Cross Chain Bridge': return 'bridge';
    case 'Privacy': return 'privacy';
    case 'RWA': return 'rwa';
    case 'Launchpad': return 'launchpad';
    case 'Chain': return 'chain';
    case 'Yield': case 'Yield Aggregator': case 'Farm': case 'Leveraged Farming':
    case 'Liquidity Manager': case 'Indexes': case 'Onchain Capital Allocator':
    case 'Risk Curators': case 'Collateral Management': case 'Basis Trading':
    case 'Dual-Token Stablecoin': case 'Staking Pool': case 'Token Locker': return 'yield';
    default: return 'generic';
  }
}

const FAMILY_ACTIONS: Record<Family, { first: string; second: string }> = {
  dex: { first: 'make a first swap against the deepest pool', second: 'add a small two-sided liquidity position and leave it open' },
  lending: { first: 'supply collateral and open a small borrow against it', second: 'repay and re-borrow once so the account shows a full credit cycle' },
  cdp: { first: 'lock collateral and mint a small amount of the stablecoin', second: 'hold or deploy the minted stablecoin inside the same system for a week' },
  yield: { first: 'deposit into the flagship vault or pool', second: 'claim or compound the first reward so the position shows earnings' },
  deriv: { first: 'open and close one small hedged position', second: 'trade a second market or expiry so the account is not a single print' },
  bridge: { first: 'bridge a small amount across to a second chain and back', second: 'bridge on a second route or asset the bridge supports' },
  privacy: { first: 'make one shielded deposit of a modest amount', second: 'withdraw to a fresh address after a delay, completing the privacy cycle' },
  rwa: { first: 'subscribe to the smallest tokenised asset on offer', second: 'hold through one full yield or reporting period' },
  launchpad: { first: 'register and complete the launchpad onboarding or allowlist step', second: 'take part in one live or simulated launch allocation round' },
  chain: { first: 'bridge funds in and make the first native transfer', second: 'use one native application on the chain so the address is a user, not a pass-through' },
  generic: { first: 'make the first core transaction the product offers', second: 'use a second surface of the product so the account shows range' },
};

/** A six-step costed farm plan for one protocol, each step with its dollars and hours. */
export function farmPlan(p: Protocol): { steps: PlanStep[]; chain: string; position: number } {
  const { chain, gas } = planRoute(p.chains);
  const position = Math.min(2500, Math.max(250, Math.round((p.tvl_usd * 0.00002) / 10) * 10));
  const fam = familyOf(p.category ?? '');
  const act = FAMILY_ACTIONS[fam];
  const g = (mult: number) => Math.max(1, Math.round(gas * mult));
  const steps: PlanStep[] = [
    {
      text: `Open a fresh wallet, fund it on ${chain} and bring ${fmtUsd(position)} of working capital in: one bridge or exchange withdrawal plus network fees, about ${fmtUsd(4 + g(1))} and 30 minutes.`,
      cost_usd: 4 + g(1), hours: 0.5,
    },
    {
      text: `On ${p.name}, ${act.first} with part of the capital, so the address holds a real position: about ${fmtUsd(g(2))} in gas and 30 minutes.`,
      cost_usd: g(2), hours: 0.5,
    },
    {
      text: `Then ${act.second}: about ${fmtUsd(g(2))} in gas and 1 hour, most of it waiting on confirmations.`,
      cost_usd: g(2), hours: 1,
    },
    {
      text: `Repeat the core action once a week for eight more weeks, varying amounts and times like a genuine user: about ${fmtUsd(g(8))} in gas and 2 hours in all.`,
      cost_usd: g(8), hours: 2,
    },
    {
      text: `Join the protocol's points, quests or governance channel and link this same wallet wherever it asks: no gas, about ${fmtUsd(0)} and 1 hour of reading and sign-ups.`,
      cost_usd: 0, hours: 1,
    },
    {
      text: `Hold the cadence until a snapshot or launch is announced, keeping the position open and your own records of every step: about ${fmtUsd(g(4))} in gas and 1 hour a month.`,
      cost_usd: g(4), hours: 1,
    },
  ];
  return { steps, chain, position };
}

// ------------------------------------------------------------ the verdict layer
//
// One stated scenario, applied to every row alike: a launch sets aside a pool of
// POOL_SHARE of the implied value for farmers; WALLETS_PER_TVL dollars of TVL draw
// one competing wallet, floored and capped (a $50M protocol's launch draws on the
// order of a hundred thousand wallets, a giant's millions); a wallet that works the
// full plan earns SHARE_WEIGHT times an average wallet's share. Cost is the plan's
// own step costs, plus the plan's hours at WAGE_USD, plus a capital drag on the
// working position.

export const SCENARIO = { pool_share: 0.1, share_weight: 10, wage_usd: 10, capital_drag: 0.015 };

export function verdictFor(implied: number, tvl: number, planCost: number, planHours: number, position: number): { gross: number; cost: number; net: number; verdict: string } {
  const wallets = Math.min(2_000_000, Math.max(5_000, Math.round(tvl / 250)));
  const gross = Math.round(implied * SCENARIO.pool_share * (SCENARIO.share_weight / wallets));
  const cost = Math.round(planCost + planHours * SCENARIO.wage_usd + position * SCENARIO.capital_drag);
  const net = gross - cost;
  const verdict = net >= cost ? 'WORTH IT' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { gross, cost, net, verdict };
}

// ------------------------------------------------------------ board assembly

const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

export function buildRadar(snapshot: Snapshot): { board: Record<string, unknown>[]; radar: RadarData } {
  const audit = auditInclusion(snapshot);
  const watch = new Set(snapshot.watchlist);
  const peers = snapshot.protocols.filter((p) => recordsToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const global = ratioStats(peers.map((p) => p.mcap_usd! / p.tvl_usd));
  const curve = sizeCurve(peers);

  const rawByCat = new Map<string, number[]>();
  for (const p of peers) {
    const cat = p.category ?? 'Uncategorised';
    (rawByCat.get(cat) ?? rawByCat.set(cat, []).get(cat)!).push(p.mcap_usd! / p.tvl_usd);
  }
  const statsByCat = new Map<string, PeerStats>();
  for (const [cat, ratios] of rawByCat) statsByCat.set(cat, shrinkStats(ratioStats(ratios), global));

  const totalsByCat = new Map<string, { all: number; live: number }>();
  for (const p of snapshot.protocols) {
    const cat = p.category ?? 'Uncategorised';
    const t = totalsByCat.get(cat) ?? { all: 0, live: 0 };
    t.all += 1;
    if (recordsToken(p)) t.live += 1;
    totalsByCat.set(cat, t);
  }

  const rows: Row[] = [];
  for (const p of snapshot.protocols) {
    if (audit.excluded.has(p.slug)) continue;
    const category = p.category ?? 'Uncategorised';
    const stats = statsByCat.get(category) ?? { ...global };
    const years = yearsListed(p.listed_at, snapshot.as_of);
    const growth = growthFactor(p.change_7d);
    const maturity = maturityFactor(years);
    const breadth = breadthFactor(p.chains);
    const totals = totalsByCat.get(category) ?? { all: 1, live: 0 };
    const tilt = Math.min(1.09, Math.max(0.97, 0.97 + 0.12 * (totals.live / totals.all)));
    const joint = growth * maturity * breadth * tilt;
    const implied = Math.max(1, Math.round(p.tvl_usd * stats.median * joint));
    const bandLo = Math.max(1, Math.round(p.tvl_usd * stats.p25 * joint));
    const bandHi = Math.max(bandLo, Math.round(p.tvl_usd * stats.p75 * joint));
    const sizeMult = sizeMultiple(curve, p.tvl_usd);
    const sizeImplied = Math.max(1, Math.round(p.tvl_usd * sizeMult * joint));

    const plan = farmPlan(p);
    const planCost = plan.steps.reduce((n, s) => n + s.cost_usd, 0);
    const planHours = plan.steps.reduce((n, s) => n + s.hours, 0);
    const v = verdictFor(implied, p.tvl_usd, planCost, planHours, plan.position);

    const peerScore = Math.min(1, stats.n / 12);
    const dispScore = Math.min(1, Math.max(0.05, 1 - stats.dispersion / 2.2));
    const dataScore = (p.change_7d !== null ? 0.5 : 0) + (p.listed_at !== null ? 0.5 : 0);
    const confidence = Math.round(100 * Math.min(0.98, Math.max(0.04, 0.45 * peerScore + 0.35 * dispScore + 0.2 * dataScore)));

    const flags: string[] = [];
    const cls = momentumClass(p.change_7d);
    if (cls === 'falling') flags.push(`TVL fell ${Math.abs(p.change_7d!).toFixed(1)}% in seven days — the footing is shrinking`);
    if (cls === 'cooling') flags.push(`TVL cooled ${Math.abs(p.change_7d!).toFixed(1)}% in seven days`);
    if (cls === 'surging' && (p.change_7d ?? 0) > 60) flags.push('TVL spiked over 60% in a week — momentum credit is discounted past +30%');
    if (p.change_7d === null) flags.push('No 7-day change reported — momentum unknown');
    if (years === null) flags.push('Listing date unreported — maturity is assumed, not measured');
    else if (years < 1) flags.push('Under a year of DefiLlama history');
    if (p.chains.length <= 1) flags.push('Single-chain reach');
    if (stats.n < 4) flags.push(`Only ${stats.n} live peer${stats.n === 1 ? '' : 's'} price this category — the band is wide`);
    if (stats.dispersion > 1.2) flags.push('Live peers disagree widely on price — trust the band, not the point');
    if (stats.median >= 1.5) flags.push('Implied value leans on a high category multiple');
    const recovery = audit.recovered.get(p.slug) ?? null;
    if (recovery === 'canonical bridge of a tokenless ecosystem') flags.push('Canonical bridge: ranked as its ecosystem\u2019s pre-token entry — a launch would be the ecosystem\u2019s, not the bridge\u2019s');
    if (recovery === 'versioned deployment of a tokenless family') flags.push('Versioned deployment of a family that records no token');
    if (recovery === 'independent bridge, not a wrapped-asset product') flags.push('Independent bridge: bridges launch less often than applications');

    const valueNorm = Math.min(1, Math.max(0, (Math.log10(Math.max(implied, 10)) - 5) / 4));
    const evPos = Math.min(1, Math.max(0, (v.net / Math.max(1, v.cost) + 1) / 5));
    const radarScore = Math.round(100 * (0.55 * valueNorm + 0.25 * (confidence / 100) + 0.2 * evPos));

    rows.push({
      slug: p.slug, name: p.name, rank: 0, category, chains: p.chains,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d,
      years_listed: years === null ? null : Math.round(years * 10) / 10,
      watchlist: watch.has(p.slug), recovery,
      implied_value_usd: implied, band_lo_usd: bandLo, band_hi_usd: bandHi,
      multiple: round4(stats.median), size_multiple: round4(sizeMult), size_implied_usd: sizeImplied,
      growth_factor: round4(growth), maturity_factor: round4(maturity),
      breadth_factor: round4(breadth), tilt_factor: round4(tilt),
      momentum: cls, confidence, peers_n: stats.n,
      verdict: v.verdict, gross_ev_usd: v.gross, verdict_cost_usd: v.cost, net_ev_usd: v.net,
      plan_cost_usd: planCost, plan_hours: planHours, position_usd: plan.position, plan_chain: plan.chain,
      farm_steps: plan.steps.map((s) => s.text), step_costs: plan.steps.map((s) => s.cost_usd),
      flags, radar_score: radarScore,
    });
  }

  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => { r.rank = i + 1; });

  const board = rows.map((r) => ({
    slug: r.slug, name: r.name, rank: r.rank, implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps, category: r.category, tvl_usd: r.tvl_usd,
    change_7d: r.change_7d, verdict: r.verdict, net_ev_usd: r.net_ev_usd,
    confidence: r.confidence, watchlist: r.watchlist,
  }));

  const live = snapshot.protocols
    .filter((p) => recordsToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, 60)
    .map((p) => ({
      name: p.name, symbol: p.symbol ?? '—', category: p.category ?? 'Uncategorised',
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, multiple: p.tvl_usd > 0 ? round4(p.mcap_usd! / p.tvl_usd) : 0,
    }));

  const rankedByCat = new Map<string, number>();
  for (const r of rows) rankedByCat.set(r.category, (rankedByCat.get(r.category) ?? 0) + 1);
  const categories = [...rankedByCat.entries()]
    .map(([category, ranked]) => {
      const s = statsByCat.get(category) ?? { ...global };
      return { category, peers_n: s.n, multiple: round4(s.median), band_lo: round4(s.p25), band_hi: round4(s.p75), ranked };
    })
    .sort((a, b) => b.ranked - a.ranked || (a.category < b.category ? -1 : 1));

  const movers = rows.filter((r) => r.change_7d !== null).sort((a, b) => b.change_7d! - a.change_7d!);
  const radar: RadarData = {
    meta: {
      as_of: snapshot.as_of, floor_usd: snapshot.floor_usd,
      protocols_seen: snapshot.protocols.length, ranked: rows.length,
      watchlist: snapshot.watchlist.length,
      live_set_aside: snapshot.protocols.filter(recordsToken).length,
      total_implied_usd: rows.reduce((n, r) => n + r.implied_value_usd, 0),
      worth_it: rows.filter((r) => r.verdict === 'WORTH IT').length,
      marginal: rows.filter((r) => r.verdict === 'MARGINAL').length,
      skip: rows.filter((r) => r.verdict === 'SKIP').length,
      top_mover: movers.length > 0 ? { name: movers[0]!.name, change_7d: movers[0]!.change_7d! } : null,
      global_multiple: round4(global.median),
    },
    scenario: { ...SCENARIO },
    categories, rows, live,
  };
  return { board, radar };
}

// ------------------------------------------------------------ gate self-check

/** Mirror of the sealed gate's board rows: a string issue, or null when the board passes. */
export function boardIssue(board: Record<string, unknown>[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const ranks = new Set<number>();
  let prev = Number.POSITIVE_INFINITY;
  let allSame = true;
  const first = board[0]?.implied_value_usd;
  const byRank = [...board].sort((a, b) => (a.rank as number) - (b.rank as number));
  for (const row of byRank) {
    const slug = row.slug as string;
    if (!slugs.has(slug)) return `row slug ${slug} is not in the snapshot`;
    if (seen.has(slug)) return `row slug ${slug} appears twice`;
    seen.add(slug);
    const rank = row.rank as number;
    if (!Number.isInteger(rank) || rank < 1 || ranks.has(rank)) return `rank ${String(rank)} is not a fresh positive integer`;
    ranks.add(rank);
    const implied = row.implied_value_usd as number;
    if (!Number.isInteger(implied) || implied < 1 || implied > 100_000_000_000_000) return `implied value ${String(implied)} out of range`;
    if (implied > prev) return 'implied value rises as rank ascends';
    if (implied !== first) allSame = false;
    prev = implied;
    const steps = row.farm_steps as string[];
    if (!Array.isArray(steps) || steps.length < 3 || steps.length > 12) return `row ${slug} farm_steps outside 3..12`;
    for (const s of steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `row ${slug} has a farm step of ${len} characters`;
    }
    if (typeof row.name !== 'string' || (row.name as string).length === 0) return `row ${slug} has an empty name`;
  }
  if (ranks.size !== board.length) return 'ranks are not exactly 1..N';
  if (allSame && board.length > 1) return 'every implied value is the same';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data file: the same figures the board was ranked from. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar).replace(/</g, '\\u003c')};\n`;
}
