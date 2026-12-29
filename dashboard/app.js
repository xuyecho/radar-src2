'use strict';
/* LaunchScope radar-4 dashboard. Renders window.RADAR (data.js, written by main.ts
   from the same model run as board.json). Hash routes: #detail=<slug>,
   #view=method, and board filters #q #cat #chain #verdict #sort #watch. */
const R = window.RADAR;
const app = document.getElementById('app');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmt$(n) {
  if (n === null || n === undefined) return '—';
  const neg = n < 0;
  const s = String(Math.abs(Math.round(n)));
  let out = '';
  for (let i = 0; i < s.length; i += 1) { if (i > 0 && (s.length - i) % 3 === 0) out += ','; out += s[i]; }
  return (neg ? '-$' : '$') + out;
}
const fmtPct = (n) => (n === null || n === undefined ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%');
const fmtX = (n) => n.toFixed(2) + 'x';
const pill = (v) => '<span class="pill ' + (v === 'WORTH IT' ? 'worth' : v === 'MARGINAL' ? 'marginal' : 'skip') + '">' + v + '</span>';
const momCls = (c) => (c === null || c === undefined ? 'flat' : c > 0.5 ? 'up' : c < -0.5 ? 'down' : 'flat');

function header(active, compact) {
  const m = R.meta;
  const nav = active === 'method'
    ? '<a href="#">&larr; back to the board</a>'
    : '<a href="#view=method">How every price and verdict is made &rarr;</a>';
  const brand = '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">' +
    '<h1>Launch<span class="scope">Scope</span> — token launch radar</h1>' + nav + '</div>';
  if (compact) {
    return brand + '<p class="sub">Sealed snapshot of <b>' + esc(m.as_of) + '</b> &middot; <b>' + m.ranked + '</b> pre-token protocols ranked &middot; <b>' + m.watchlist + '/' + m.watchlist + '</b> watchlist covered &middot; <b>' + m.worth_it + '</b> worth farming, <b>' + m.marginal + '</b> marginal, <b>' + m.skip + '</b> skip.</p>';
  }
  return '' + brand +
    '<p class="sub">Every protocol in the sealed snapshot of <b>' + esc(m.as_of) + '</b> that records <b>no token yet</b>, priced from the snapshot\u2019s own live-token peers and judged against the real cost of farming it. ' +
    '<b>' + m.ranked + '</b> ranked &middot; <b>' + m.watchlist + '/' + m.watchlist + '</b> watchlist covered &middot; <b>' + m.live_set_aside + '</b> already-trading protocols set aside, not ranked.</p>' +
    '<div class="stats">' +
    '<div class="stat"><div class="k">Protocols ranked</div><div class="v">' + m.ranked + '</div></div>' +
    '<div class="stat"><div class="k">Watchlist covered</div><div class="v">' + m.watchlist + '<small> / ' + m.watchlist + '</small></div></div>' +
    '<div class="stat amber"><div class="k">Total implied value</div><div class="v">' + fmt$(m.total_implied_usd) + '</div></div>' +
    '<div class="stat green"><div class="k">Worth farming</div><div class="v">' + m.worth_it + '<small> clear their costs</small></div></div>' +
    '<div class="stat"><div class="k">Marginal</div><div class="v">' + m.marginal + '<small> &middot; ' + m.skip + ' skip</small></div></div>' +
    '<div class="stat"><div class="k">Top 7d mover</div><div class="v" style="font-size:16px;padding-top:4px">' + (m.top_mover ? esc(m.top_mover.name) + ' <span class="up">' + fmtPct(m.top_mover.change_7d) + '</span>' : '—') + '</div></div>' +
    '</div>' +
    '<div class="method"><b>Model.</b> <span class="fx">implied = TVL x category median mcap/TVL x growth x maturity x breadth x token-rate tilt</span> — the multiple is the median of the snapshot\u2019s own live-token protocols in the same category (global median ' + fmtX(m.global_multiple) + '), shrunk toward the global pool when a category has few peers. ' +
    '<b>Verdict.</b> A launch pool of <b>10% of implied value</b>; a wallet working the full plan earns a 10x-weighted share against one competing wallet per $250 of TVL (floored at 5,000 wallets, capped at 2,000,000); cost is the plan\u2019s own step costs + hours at $10 + 1.5% capital drag. <b>WORTH IT</b> clears its costs twice over, <b>MARGINAL</b> clears them once, <b>SKIP</b> does not.</div>';
}

function readState() {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  return {
    detail: h.get('detail') || '', view: h.get('view') || '',
    q: h.get('q') || '', cat: h.get('cat') || '', chain: h.get('chain') || '',
    verdict: h.get('verdict') || '', sort: h.get('sort') || 'rank', watch: h.get('watch') === '1',
  };
}
function pushState(st) {
  const p = new URLSearchParams();
  if (st.detail) p.set('detail', st.detail);
  if (st.view) p.set('view', st.view);
  if (st.q) p.set('q', st.q);
  if (st.cat) p.set('cat', st.cat);
  if (st.chain) p.set('chain', st.chain);
  if (st.verdict) p.set('verdict', st.verdict);
  if (st.sort && st.sort !== 'rank') p.set('sort', st.sort);
  if (st.watch) p.set('watch', '1');
  history.replaceState(null, '', '#' + p.toString());
}

const SORTS = {
  rank: (a, b) => a.rank - b.rank,
  implied: (a, b) => b.implied_value_usd - a.implied_value_usd,
  tvl: (a, b) => b.tvl_usd - a.tvl_usd,
  change: (a, b) => (b.change_7d === null ? -1e9 : b.change_7d) - (a.change_7d === null ? -1e9 : a.change_7d),
  confidence: (a, b) => b.confidence - a.confidence,
  net: (a, b) => b.net_ev_usd - a.net_ev_usd,
};
function filtered(st) {
  const q = st.q.trim().toLowerCase();
  return R.rows.filter((r) =>
    (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (st.cat === '' || r.category === st.cat) &&
    (st.chain === '' || r.chains.includes(st.chain)) &&
    (st.verdict === '' || r.verdict === st.verdict) &&
    (!st.watch || r.watchlist)).sort(SORTS[st.sort] || SORTS.rank);
}
function rowHtml(r) {
  return '<tr data-slug="' + esc(r.slug) + '">' +
    '<td class="rank">' + r.rank + '</td>' +
    '<td><div class="pname">' + esc(r.name) + '</div><div class="pmeta">' +
    '<span class="chip">' + esc(r.category) + '</span>' + (r.watchlist ? '<span class="chip wl">watchlist</span>' : '') +
    (r.recovery ? '<span class="chip">audit add-back</span>' : '') + esc(r.chains.slice(0, 3).join(' · ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</div></td>' +
    '<td class="num">' + fmt$(r.tvl_usd) + '</td>' +
    '<td class="num ' + momCls(r.change_7d) + '">' + fmtPct(r.change_7d) + '<div class="pmeta">' + esc(r.momentum) + '</div></td>' +
    '<td class="num"><span class="val">' + fmt$(r.implied_value_usd) + '</span><div class="band">' + fmt$(r.band_lo_usd) + ' – ' + fmt$(r.band_hi_usd) + '</div></td>' +
    '<td class="num">' + fmtX(r.multiple) + '</td>' +
    '<td><span class="conf"><i style="width:' + r.confidence + '%"></i></span>' + r.confidence + '</td>' +
    '<td class="num ' + (r.net_ev_usd > 0 ? 'up' : 'down') + '">' + fmt$(r.net_ev_usd) + '</td>' +
    '<td>' + pill(r.verdict) + '</td></tr>';
}

function renderBoard(st) {
  const cats = [...new Set(R.rows.map((r) => r.category))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const opt = (v, cur, lbl) => '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(lbl || v) + '</option>';
  app.innerHTML = header('board') +
    '<div class="controls">' +
    '<input type="search" id="f-q" placeholder="Search protocols" value="' + esc(st.q) + '">' +
    '<select id="f-cat">' + opt('', st.cat, 'All categories') + cats.map((c) => opt(c, st.cat)).join('') + '</select>' +
    '<select id="f-chain">' + opt('', st.chain, 'All chains') + chains.map((c) => opt(c, st.chain)).join('') + '</select>' +
    '<select id="f-verdict">' + opt('', st.verdict, 'All verdicts') + ['WORTH IT', 'MARGINAL', 'SKIP'].map((v) => opt(v, st.verdict)).join('') + '</select>' +
    '<select id="f-sort">' + [['rank', 'Sort: board rank'], ['implied', 'Sort: implied value'], ['tvl', 'Sort: TVL'], ['change', 'Sort: 7d change'], ['confidence', 'Sort: confidence'], ['net', 'Sort: net EV']].map(([v, l]) => opt(v, st.sort, l)).join('') + '</select>' +
    '<label class="chk"><input type="checkbox" id="f-watch"' + (st.watch ? ' checked' : '') + '> watchlist only</label>' +
    '<span class="count" id="f-count"></span></div>' +
    '<table class="board"><thead><tr><th>#</th><th>Protocol</th><th class="num">TVL</th><th class="num">7d TVL</th>' +
    '<th class="num">Implied value (p25 – p75)</th><th class="num">Mult</th><th>Confidence</th><th class="num">Net EV</th><th>Verdict</th></tr></thead>' +
    '<tbody id="f-body"></tbody></table>' +
    '<p class="foot">Click any row for the full model breakdown, the costed farm plan and the verdict maths. ' +
    'Prices are model estimates from the sealed ' + esc(R.meta.as_of) + ' snapshot — the p25–p75 band is the honest range, the point value is its middle. Not investment advice.</p>';
  app.setAttribute('aria-busy', 'false');
  const draw = () => {
    const rows = filtered(st);
    document.getElementById('f-body').innerHTML = rows.map(rowHtml).join('');
    document.getElementById('f-count').textContent = rows.length + ' of ' + R.rows.length + ' protocols';
    document.querySelectorAll('#f-body tr').forEach((tr) => tr.addEventListener('click', () => {
      location.hash = 'detail=' + encodeURIComponent(tr.getAttribute('data-slug'));
    }));
  };
  const bind = (id, key, isCheck) => {
    const el = document.getElementById(id);
    el.addEventListener(isCheck ? 'change' : 'input', () => {
      st[key] = isCheck ? el.checked : el.value;
      pushState(st); draw();
    });
    if (!isCheck && el.tagName === 'SELECT') el.addEventListener('change', () => { st[key] = el.value; pushState(st); draw(); });
  };
  bind('f-q', 'q'); bind('f-cat', 'cat'); bind('f-chain', 'chain'); bind('f-verdict', 'verdict'); bind('f-sort', 'sort'); bind('f-watch', 'watch', true);
  draw();
}

function kv(k, v) { return '<tr><td class="k">' + k + '</td><td class="v">' + v + '</td></tr>'; }

function renderDetail(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) { renderBoard(readState()); return; }
  const catStats = R.categories.find((c) => c.category === r.category);
  const pool = Math.round(r.implied_value_usd * R.scenario.pool_share);
  const timeCost = Math.round(r.plan_hours * R.scenario.wage_usd);
  const drag = r.verdict_cost_usd - r.plan_cost_usd - timeCost;
  const shareRaw = pool > 0 ? 100 * r.gross_ev_usd / pool : 0;
  const sharePct = shareRaw > 0 && shareRaw < 0.01 ? '<0.01' : shareRaw.toFixed(2);
  const span = Math.max(1, r.band_hi_usd - r.band_lo_usd);
  const pos = Math.min(1, Math.max(0, (r.implied_value_usd - r.band_lo_usd) / span));
  const peers = R.live.filter((l) => l.category === r.category).slice(0, 5);
  app.innerHTML = '<p><a class="back" href="#">&larr; back to the board</a></p>' + header('detail', true) +
    '<div class="dhead"><h1>' + esc(r.name) + '</h1>' + pill(r.verdict) +
    '<span class="pill mom">' + esc(r.momentum) + ' ' + fmtPct(r.change_7d) + '</span>' +
    (r.watchlist ? '<span class="chip wl">on the house watchlist</span>' : '') +
    (r.recovery ? '<span class="chip">inclusion audit add-back: ' + esc(r.recovery) + '</span>' : '') + '</div>' +
    '<p class="sub">Rank <b>#' + r.rank + '</b> of ' + R.rows.length + ' &middot; ' + esc(r.category) + ' &middot; ' + esc(r.chains.join(', ')) + ' &middot; radar score <b>' + r.radar_score + '</b>/100</p>' +
    '<div class="dgrid"><div>' +
    '<div class="card"><h3>Implied value if it launched today</h3><div class="bigval">' + fmt$(r.implied_value_usd) + '</div>' +
    '<div class="bandbar"><i style="left:6%;width:88%"></i><b style="left:calc(' + (6 + pos * 88).toFixed(1) + '% - 1px)"></b></div>' +
    '<div class="bandlbl"><span>p25 ' + fmt$(r.band_lo_usd) + '</span><span>peer band</span><span>p75 ' + fmt$(r.band_hi_usd) + '</span></div>' +
    '<table class="kv" style="margin-top:8px">' +
    kv('TVL (snapshot)', fmt$(r.tvl_usd)) +
    kv('Category median multiple', fmtX(r.multiple) + (catStats ? ' <span style="color:var(--faint)">(' + catStats.peers_n + ' live peers, p25 ' + fmtX(catStats.band_lo) + ' – p75 ' + fmtX(catStats.band_hi) + ')</span>' : '')) +
    kv('Growth factor', fmtX(r.growth_factor) + ' <span style="color:var(--faint)">(' + esc(r.momentum) + ', ' + fmtPct(r.change_7d) + ' in 7d)</span>') +
    kv('Maturity factor', fmtX(r.maturity_factor) + ' <span style="color:var(--faint)">(' + (r.years_listed === null ? 'listing date unreported' : r.years_listed.toFixed(1) + ' years tokenless') + ')</span>') +
    kv('Breadth factor', fmtX(r.breadth_factor) + ' <span style="color:var(--faint)">(' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')</span>') +
    kv('Token-rate tilt', fmtX(r.tilt_factor)) +
    '<tr class="total"><td class="k">Implied value</td><td class="v">' + fmt$(r.implied_value_usd) + '</td></tr>' +
    kv('Size-decay check', fmtX(r.size_multiple) + ' &rarr; ' + fmt$(r.size_implied_usd) + ' <span style="color:var(--faint)">(what the live market pays per TVL dollar at this size, curve-fitted)</span>') +
    kv('Confidence', r.confidence + '/100 <span style="color:var(--faint)">(peer count, peer agreement, data completeness)</span>') +
    '</table></div>' +
    '<div class="card" style="margin-top:12px"><h3>Watch-outs</h3>' +
    (r.flags.length ? '<ul class="flags">' + r.flags.map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>' : '<p style="color:var(--dim);margin:0">None flagged: momentum, history, reach and peer agreement all read clean.</p>') +
    '</div></div><div>' +
    '<div class="verdictbox ' + (r.verdict === 'WORTH IT' ? 'worth' : r.verdict === 'MARGINAL' ? 'marginal' : 'skip') + '">' +
    '<div class="big">' + r.verdict + ' — net EV ' + fmt$(r.net_ev_usd) + '</div>' +
    '<table class="kv" style="margin-top:6px">' +
    kv('Launch pool (10% of implied)', fmt$(pool)) +
    kv('Expected gross, full-plan wallet', fmt$(r.gross_ev_usd) + ' <span style="color:var(--faint)">(' + sharePct + '% of the pool)</span>') +
    kv('Plan step costs', fmt$(r.plan_cost_usd)) +
    kv('Time (' + r.plan_hours + ' h at $10)', fmt$(timeCost)) +
    kv('Capital drag (1.5% of ' + fmt$(r.position_usd) + ')', fmt$(drag)) +
    '<tr class="total"><td class="k">Net EV</td><td class="v">' + fmt$(r.net_ev_usd) + '</td></tr></table>' +
    '<p style="color:var(--dim);margin:8px 0 0;font-size:12.5px">Route: farm it on <b style="color:var(--ink)">' + esc(r.plan_chain) + '</b> (cheapest gas of its chains). WORTH IT = net covers the full cost twice over; MARGINAL = covers it once; SKIP = the plan costs more than the expected share.</p></div>' +
    '<div class="card" style="margin-top:12px"><h3>Farm plan — ' + r.farm_steps.length + ' steps, ' + fmt$(r.plan_cost_usd) + ' + ' + r.plan_hours + ' h</h3>' +
    '<ol class="plan">' + r.farm_steps.map((s, i) => '<li>' + esc(s) + ' <span class="pc">[' + fmt$(r.step_costs[i]) + ']</span></li>').join('') + '</ol></div>' +
    '<div class="card" style="margin-top:12px"><h3>Live peers in ' + esc(r.category) + ' (already trading — the pricing evidence)</h3>' +
    (peers.length ? '<table class="kv">' + peers.map((l) => kv(esc(l.name) + ' (' + esc(l.symbol) + ')', 'mcap ' + fmt$(l.mcap_usd) + ' · ' + fmtX(l.multiple))).join('') + '</table>'
      : '<p style="color:var(--dim);margin:0">No live peer from this category sits in the snapshot\u2019s top set; the multiple leans on category peers outside it and the global median.</p>') +
    '</div></div></div>' +
    '<p class="foot">Model estimates from the sealed ' + esc(R.meta.as_of) + ' snapshot only. Bands and verdicts move with the peer evidence, not with any live price.</p>';
  app.setAttribute('aria-busy', 'false');
  window.scrollTo(0, 0);
}

function renderMethod() {
  const m = R.meta;
  const excluded = m.protocols_seen - m.live_set_aside - m.ranked;
  app.innerHTML = header('method', true) +
    '<h2>Methodology — how every number on the board is made</h2>' +
    '<div class="cols">' +
    '<div class="card"><h3>How a price is made</h3>' +
    '<p><b>Peers, not guesses.</b> For each category, take every protocol in the snapshot that already trades (market cap and TVL both recorded) and compute its market-cap/TVL ratio. The category multiple is the <b>median</b> of those ratios, shrunk toward the global median (' + fmtX(m.global_multiple) + ') by peer count, so a two-peer category cannot shout, and clamped to 0.03x–2.50x so no thin category prices the board.</p>' +
    '<p><b>Four adjustments.</b> Growth: an asymmetric read of the 7-day TVL change — rises earn credit that peaks near +30% and decays (froth), falls bite at 0.8 points per point. Maturity: years run tokenless, saturating near four. Breadth: +3% per extra chain, capped at five. Tilt: categories whose members mostly already have tokens get a small premium.</p>' +
    '<p><b>The band is the answer.</b> The p25–p75 of the peer ratios gives every row a value band; the point value is its middle. Confidence blends peer count, peer agreement and data completeness. A second, independent check — a curve fitted to how the live market\u2019s multiple decays with size — is printed on every detail page next to the headline value.</p></div>' +
    '<div class="card"><h3>The verdict scenario</h3>' +
    '<p>One scenario, stated once, applied to all ' + m.ranked + ' rows alike: a launch sets aside a pool of <b>10% of implied value</b> for farmers. Competing wallets scale with size — one per <b>$250 of TVL</b>, floored at 5,000, capped at 2,000,000. A wallet that works the full six-step plan earns a <b>10x-weighted</b> share of the pool.</p>' +
    '<p>Cost is the plan\u2019s own arithmetic: its step costs (gas on the protocol\u2019s cheapest chain, plus funding), its hours at <b>$10/hour</b>, and a <b>1.5%</b> drag on the working position. <b>WORTH IT</b>: expected gross covers the full cost at least twice. <b>MARGINAL</b>: covers it once. <b>SKIP</b>: the plan costs more than the share it can expect — most giant, slow protocols land here, and the board says so.</p>' +
    '<p>On this snapshot that leaves <b>' + m.worth_it + ' WORTH IT</b>, <b>' + m.marginal + ' MARGINAL</b> and <b>' + m.skip + ' SKIP</b> — a short, honest work list instead of ' + m.ranked + ' equal-looking rows.</p></div>' +
    '<div class="card"><h3>The inclusion audit</h3>' +
    '<p>Of ' + m.protocols_seen + ' protocols in the snapshot, <b>' + m.live_set_aside + '</b> already record a token and are set aside as pricing evidence. <b>' + excluded + '</b> record no token but are still excluded: exchange balance trackers, staking derivatives, wrapped or staked products by name, exchange-issued products, wrapped-asset names the word rules miss, and any product whose family already records a token (a bare symbol counts: the parent token\u2019s symbol rides on its product entries). The one exception is the house\u2019s own call: a slug on the watchlist is never cut by the family rule — the house judged that family pre-token, and the watchlist is a floor this board always covers.</p>' +
    '<p>Three blanket cuts were re-opened where the snapshot\u2019s own fields say they were too broad: <b>versioned deployments</b> (a V2 or V3 of a family that records no token anywhere is a pre-token protocol, not a token product), <b>independent bridges</b> that are not wrapped-asset wrappers, and <b>canonical bridges of tokenless ecosystems</b>, ranked as that ecosystem\u2019s pre-token entry and flagged as such. Every add-back is labelled on its row and its detail page.</p></div>' +
    '<div class="card"><h3>What would change our mind</h3>' +
    '<p>Prices here are frozen at the snapshot of <b>' + esc(m.as_of) + '</b>. A protocol that has since announced or shipped a token, a TVL collapse after that date, or a points programme with published weights would all move a row — none of that is in the sealed data, so none of it is in the model. Within the snapshot, the fastest way to break a row is its own band: where peers disagree (wide p25–p75), confidence drops and the verdict hardens against thin evidence.</p></div>' +
    '</div>' +
    '<h2>Category multiples — the peer evidence, category by category</h2>' +
    '<table class="cats"><thead><tr><th>Category</th><th>Live peers</th><th>Median multiple</th><th>p25</th><th>p75</th><th>Ranked rows</th></tr></thead><tbody>' +
    R.categories.map((c) => '<tr><td>' + esc(c.category) + '</td><td>' + c.peers_n + '</td><td>' + fmtX(c.multiple) + '</td><td>' + fmtX(c.band_lo) + '</td><td>' + fmtX(c.band_hi) + '</td><td>' + c.ranked + '</td></tr>').join('') +
    '</tbody></table>' +
    '<h2>Already trading — set aside, not ranked (top 15 by market cap)</h2>' +
    '<table class="cats"><thead><tr><th>Protocol</th><th>Symbol</th><th>Category</th><th>TVL</th><th>Market cap</th><th>Multiple</th></tr></thead><tbody>' +
    R.live.slice(0, 15).map((l) => '<tr><td>' + esc(l.name) + '</td><td>' + esc(l.symbol) + '</td><td>' + esc(l.category) + '</td><td>' + fmt$(l.tvl_usd) + '</td><td>' + fmt$(l.mcap_usd) + '</td><td>' + fmtX(l.multiple) + '</td></tr>').join('') +
    '</tbody></table>' +
    '<p class="foot">LaunchScope radar-4. Built from the sealed snapshot alone — no live prices, no network calls, no hardcoded names in the value model.</p>';
  app.setAttribute('aria-busy', 'false');
  window.scrollTo(0, 0);
}

function route() {
  const st = readState();
  if (st.detail) renderDetail(st.detail);
  else if (st.view === 'method') renderMethod();
  else renderBoard(st);
}
window.addEventListener('hashchange', route);
route();
