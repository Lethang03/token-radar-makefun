// Token Radar dashboard. Reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the board, the detail view, the launched comparables
// and the methodology. No network: every byte shown is in data.js.
// The page recomputes each row's implied value with impliedOf() and rebuilds
// its farm plan with farmSteps() from the same snapshot figures main.ts used,
// so the page's arithmetic and the board.json it sits beside are one model.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;
  var M = DATA.model;
  var state = { q: '', category: 'all', chain: 'all', status: 'all', sort: 'implied', tab: 'board', p: null };
  var fmtUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return fmtUsd.format(n);
  }
  function pct(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; return (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function age(n) { if (n === null || n === undefined) return 'unknown'; return n >= 365 ? (n / 365).toFixed(1) + 'y' : n + 'd'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
  function ageDays(asOf, listed) {
    if (!listed) return null;
    var a = Date.parse(asOf + 'T00:00:00Z'), b = Date.parse(listed + 'T00:00:00Z');
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.max(0, Math.floor((a - b) / 86400000));
  }
  // impliedOf: TVL x category ratio x growth x maturity — the same formula
  // main.ts scores with. ratio comes from DATA.ratios, never from a name.
  function impliedOf(row) {
    var growth = clamp(row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d, M.growth_floor, M.growth_cap);
    var growthMult = 1 + (growth / 100) * M.growth_weight;
    var ageV = row.age_days === null || row.age_days === undefined ? M.unknown_age_days : row.age_days;
    var ageMult = M.maturity_floor + (Math.min(Math.max(ageV, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
    return { value: Math.max(1, Math.round(row.tvl_usd * row.ratio * growthMult * ageMult)), growth: growth, growthMult: growthMult, ageMult: ageMult };
  }
  function chainOf(p) { return p.chains && p.chains.length ? p.chains[0] : 'its main chain'; }
  function gasFor(chain) {
    if (chain === 'Ethereum') return 'about $3–$8 of gas per transaction';
    if (chain === 'Solana' || chain === 'Sui' || chain === 'Aptos' || chain === 'Near') return 'under $0.10 of gas per transaction';
    if (chain === 'Bitcoin') return 'about $1–$3 of network fees per transaction';
    return 'about $0.20–$2 of gas per transaction';
  }
  function capitalFor(p) { if (p.tvl_usd >= 1e9) return 200; if (p.tvl_usd >= 2.5e8) return 150; if (p.tvl_usd >= 1e8) return 100; return 50; }
  function holdFor(ageV) { if (ageV === null || ageV === undefined) return 45; if (ageV < 180) return 60; if (ageV < 365) return 45; return 30; }
  function coreActions(p, capital, chain, chain2) {
    var c = (p.category || '').toLowerCase(), n = p.name, s2 = chain2 || chain;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return ['Supply $' + capital + ' of USDC to ' + n + ' on ' + chain + ' as collateral and leave the deposit earning.', 'Borrow $' + Math.round(capital / 4) + ' against that deposit on ' + s2 + ', repay it within a week, and keep the borrow history on record.'];
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('yield') >= 0) return ['Provide $' + capital + ' of liquidity to ' + n + "'s largest pool on " + chain + ' (a stable pair if one is listed) and keep the LP tokens.', 'Swap $' + Math.round(capital / 2) + ' through ' + n + ' on ' + s2 + ' once a week, alternating the pair so the router sees repeat use.'];
    if (c.indexOf('bridge') >= 0 || c.indexOf('cross chain') >= 0) return ['Bridge $' + capital + ' of USDC to ' + chain + ' through ' + n + ' and hold the bridged funds in its app for a full week.', 'Bridge $' + Math.round(capital / 2) + ' back or onward to ' + s2 + ' through ' + n + ' so the route is used in both directions.'];
    if (c.indexOf('stak') >= 0 || c.indexOf('restak') >= 0) return ['Stake $' + capital + " of the chain asset through " + n + ' on ' + chain + ' and keep the staking receipt token in the same wallet.', 'Claim or restake the staking rewards from ' + n + ' once a week instead of letting them sit unclaimed.'];
    if (c.indexOf('perp') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('option') >= 0) return ['Deposit $' + capital + ' of USDC as margin on ' + n + ' (' + chain + ') and open one small hedged position, sized under 10% of the deposit.', 'Close and reopen a small position on ' + n + ' each week on ' + s2 + ', keeping total fees under $5 a week.'];
    if (c.indexOf('prediction') >= 0) return ['Fund $' + capital + ' on ' + n + ' (' + chain + ') and take one small position in a market that settles within 30 days.', 'Place a second, smaller position in a different market on ' + n + ' the following week and let both settle.'];
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('vault') >= 0 || c.indexOf('manager') >= 0) return ['Deposit $' + capital + ' into a ' + n + ' vault on ' + chain + ' and hold the vault shares for the full qualifying window.', "Check the vault's allocation report on " + n + ' each week and top up $' + Math.round(capital / 5) + ' after any rebalance.'];
    if (c.indexOf('stable') >= 0) return ['Mint or deposit $' + capital + ' of the stable asset through ' + n + ' on ' + chain + " and hold it in the protocol's own app.", 'Redeem $' + Math.round(capital / 4) + ' back through ' + n + ' on ' + s2 + ' to prove the mint-and-redeem loop, then re-deposit it.'];
    if (c.indexOf('rwa') >= 0 || c.indexOf('basis') >= 0) return ['Mint $' + capital + " of " + n + "'s yield-bearing asset on " + chain + ' and hold it so the yield accrues to your wallet.', 'Claim the accrued yield from ' + n + ' once a month and re-mint it on ' + s2 + ' to compound the position.'];
    if (c.indexOf('insurance') >= 0) return ['Buy $' + capital + ' of cover from ' + n + ' on ' + chain + ' for a protocol you already use, and keep the policy active.', 'Review the cover terms on ' + n + ' each month and renew before expiry so the policy never lapses.'];
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return ['Route $' + capital + ' of real spending or transfers through ' + n + ' on ' + chain + ' over the next month.', 'Make a second, smaller payment through ' + n + ' on ' + s2 + ' the following week to show repeat use.'];
    return ['Deposit $' + capital + ' of USDC into ' + n + ' on ' + chain + ' and use its main feature (deposit, swap or vote) the same day.', 'Repeat the same action with $' + Math.round(capital / 2) + ' on ' + s2 + ' the next week so the protocol sees activity on two chains.'];
  }
  // farmSteps: six steps from category, chains, TVL and age. Each step states
  // its cost and its time; nothing here is a slogan.
  function farmSteps(p) {
    var chain = chainOf(p), chain2 = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    var capital = capitalFor(p), hold = holdFor(p.age_days), gas = gasFor(chain);
    var a = coreActions(p, capital, chain, chain2);
    var steps = [
      'Set up a fresh wallet that holds only the $' + capital + ' you plan to farm plus gas on ' + chain + ', and store its seed phrase offline on paper. Cost: ' + gas + ' for the first transaction. Time: 10 minutes to set up.',
      a[0] + ' Cost: $' + capital + ' of capital and ' + gas + '. Time: 15 minutes to set up.',
      a[1] + ' Cost: about $' + Math.round(capital / 2) + ' of capital and ' + gas + '. Time: 15 minutes.',
      'Do one qualifying action every week on ' + p.name + ' — a deposit, swap, vote or claim — and open its points or rewards page to confirm the activity counted. Cost: ' + gas + ' a week. Time: 10 minutes a week.',
      'Hold the position for at least ' + hold + ' days' + (p.age_days === null ? '' : ' (the protocol has run ' + p.age_days + ' days since DefiLlama first listed it)') + ' so the activity spans more than one snapshot. Cost: the $' + capital + ' stays locked in the position. Time: ' + hold + ' days.',
      'Before withdrawing, check the rewards page only through ' + p.name + "'s own site, never pay a fee to claim, then withdraw in two tranches and log every transaction hash. Cost: " + gas + ' to exit. Time: 15 minutes.'
    ];
    return steps.map(function (s) { s = s.trim().replace(/\s+/g, ' '); return s.length > 600 ? s.slice(0, 597) + '...' : s; });
  }
  function readHash() {
    // A link carries the whole state: reset first, so a stale filter or
    // protocol from an earlier link never leaks into the next one.
    state = { q: '', category: 'all', chain: 'all', status: 'all', sort: 'implied', tab: 'board', p: null };
    var h = window.location.hash.replace(/^#/, '');
    if (!h) return;
    var q = new URLSearchParams(h);
    ['q', 'category', 'chain', 'status', 'sort', 'tab', 'p'].forEach(function (k) { if (q.get(k)) state[k] = q.get(k); });
  }
  function writeHash() {
    var q = new URLSearchParams();
    ['q', 'category', 'chain', 'status', 'sort', 'tab', 'p'].forEach(function (k) { if (state[k] && state[k] !== 'all' && !(k === 'sort' && state[k] === 'implied') && !(k === 'tab' && state[k] === 'board')) q.set(k, state[k]); });
    var s = q.toString();
    history.replaceState(null, '', s ? '#' + s : window.location.pathname + window.location.search);
  }
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.status === 'watchlist' && !r.watchlist) return false;
      if (state.status === 'early' && r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var dir = -1;
    rows.sort(function (a, b) {
      if (state.sort === 'tvl') return (b.tvl_usd - a.tvl_usd) * 1 || a.slug.localeCompare(b.slug);
      if (state.sort === 'growth') return ((b.change_7d || 0) - (a.change_7d || 0)) || a.slug.localeCompare(b.slug);
      if (state.sort === 'name') return a.name.localeCompare(b.name);
      return (b.implied_value_usd - a.implied_value_usd) || a.slug.localeCompare(b.slug);
    });
    return rows;
  }
  function renderBoard() {
    var rows = filtered();
    document.getElementById('count').textContent = rows.length + ' of ' + DATA.rows.length + ' protocols';
    if (!rows.length) { app.innerHTML = '<p class="empty">No protocol matches that filter. Clear the search or pick another category.</p>'; return; }
    var html = '<table><thead><tr><th class="num">#</th><th>Protocol</th><th>Category</th><th>Chains</th><th class="num">TVL</th><th class="num">7d</th><th class="num">Age</th><th class="num">Implied value</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var g = r.change_7d === null ? 'n/a' : '<span class="' + (r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</span>';
      html += '<tr data-slug="' + esc(r.slug) + '" class="' + (state.p === r.slug ? 'sel' : '') + '"><td class="num">' + r.rank + '</td><td><strong>' + esc(r.name) + '</strong> ' + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '<span class="badge early">EARLY</span>') + '<br><span class="note">' + esc(r.slug) + '</span></td><td>' + esc(r.category || 'Uncategorised') + '</td><td>' + esc((r.chains || []).slice(0, 3).join(', ')) + '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + g + '</td><td class="num">' + age(r.age_days) + '</td><td class="num val">' + money(r.implied_value_usd) + '</td></tr>';
    });
    html += '</tbody></table><p class="note">Click a row for its detail view: the model arithmetic, the comparables for its category, and the six-step farm plan. Ranks are by implied value; sorting reorders the view only.</p>';
    app.innerHTML = html;
    app.querySelectorAll('tr[data-slug]').forEach(function (tr) { tr.addEventListener('click', function () { select(tr.getAttribute('data-slug')); }); });
  }
  function ratioFor(cat) { var f = DATA.ratios.filter(function (x) { return x.category === cat; }); return f.length ? f[0] : null; }
  function select(slug) {
    state.p = slug; writeHash(); renderBoard(); renderDetail();
    var d = document.getElementById('detail');
    if (d && !d.hidden) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function renderDetail() {
    var box = document.getElementById('detail');
    if (!state.p) { box.hidden = true; box.innerHTML = ''; return; }
    var r = null; DATA.rows.forEach(function (x) { if (x.slug === state.p) r = x; });
    if (!r) { box.hidden = true; return; }
    var v = impliedOf(r), ratio = ratioFor(r.ratio_category), steps = farmSteps(r);
    var comp = DATA.live.filter(function (l) { return l.category === r.category; }).slice(0, 3);
    var compHtml = comp.length ? comp.map(function (l) { return esc(l.name) + ' — market cap ' + money(l.mcap_usd) + ' on TVL ' + money(l.tvl_usd) + ' (FDV/TVL ' + (l.ratio === null ? 'n/a' : l.ratio.toFixed(2)) + ')'; }).join('<br>') : 'No tokened protocol in this category is in the top 24 by market cap; the ratio below still comes from every tokened protocol in the category.';
    box.hidden = false;
    box.innerHTML = '<h2>#' + r.rank + ' — ' + esc(r.name) + '</h2>' +
      '<div class="meta"><span>Category <b>' + esc(r.category || 'Uncategorised') + '</b></span><span>Chains <b>' + esc((r.chains || []).join(', ')) + '</b></span><span>TVL <b>' + money(r.tvl_usd) + '</b></span><span>7-day <b>' + pct(r.change_7d) + '</b></span><span>Age <b>' + age(r.age_days) + '</b></span><span>Status <b>' + (r.watchlist ? 'Watchlist' : 'Early — outside the watchlist') + '</b></span></div>' +
      '<p>This protocol <strong>records no token</strong> in the DefiLlama snapshot of ' + esc(DATA.as_of) + '. That is the record, not proof it has none — and no launch date or airdrop is promised here.</p>' +
      '<div class="calc"><strong>How the implied value is worked out</strong><br>' +
      'implied = TVL × category ratio × growth × maturity<br>' +
      '= <code>' + money(r.tvl_usd) + ' × ' + r.ratio.toFixed(4) + ' × ' + v.growthMult.toFixed(4) + ' × ' + v.ageMult.toFixed(4) + '</code> = <strong class="val">' + money(r.implied_value_usd) + '</strong><br>' +
      '<span class="note">Category ratio ' + r.ratio.toFixed(4) + ' for ' + esc(r.ratio_category) + (ratio ? ' (median FDV/TVL of ' + ratio.n + ' tokened comparables: ' + (ratio.median === null ? 'none' : ratio.median.toFixed(4)) + ', shrunk toward the global median ' + DATA.global_median_ratio.toFixed(4) + ')' : '') + '. Growth ' + pct(v.growth) + ' (clamped ' + M.growth_floor + '%…+' + M.growth_cap + '%). Maturity ' + v.ageMult.toFixed(4) + ' from ' + (r.age_days === null ? 'unknown age' : r.age_days + ' days') + '. Recomputed in this page: ' + money(v.value) + ' — the board carries ' + money(r.implied_value_usd) + ' (any tie is nudged down $1).</span></div>' +
      '<h3>Comparables in ' + esc(r.category || 'Uncategorised') + '</h3><p>' + compHtml + '</p>' +
      '<h3>Farm plan — six steps</h3><ol class="steps">' + steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Each step states what it costs and how long it takes. Use only the protocol\u2019s own site for claims; never pay a fee to claim a reward.</p>' +
      '<p><button class="link" id="closeDetail">Close detail</button></p>';
    document.getElementById('closeDetail').addEventListener('click', function () { state.p = null; writeHash(); renderBoard(); renderDetail(); });
  }
  function renderLive() {
    var cats = DATA.ratios.filter(function (x) { return x.n > 0; }).sort(function (a, b) { return b.n - a.n; });
    var html = '<h2 class="sec">Already launched — the comparables</h2><p>These protocols already trade, so they are <strong>not ranked</strong> on the board. They are the market the model learns from: each category\u2019s ratio is the median market-cap/TVL of its tokened protocols, shrunk toward the global median ' + DATA.global_median_ratio.toFixed(4) + ' when the category has few of them.</p>';
    html += '<h2 class="sec">Category ratios (FDV/TVL)</h2><table><thead><tr><th>Category</th><th class="num">Comparables</th><th class="num">Median FDV/TVL</th><th class="num">Ratio used</th></tr></thead><tbody>';
    cats.forEach(function (c) { html += '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.n + '</td><td class="num">' + (c.median === null ? '—' : c.median.toFixed(4)) + '</td><td class="num val">' + c.ratio.toFixed(4) + '</td></tr>'; });
    html += '</tbody></table>';
    html += '<h2 class="sec">Largest tokened protocols by market cap</h2><table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">FDV/TVL</th></tr></thead><tbody>';
    DATA.live.forEach(function (l) { html += '<tr><td><strong>' + esc(l.name) + '</strong></td><td>' + esc(l.category || 'Uncategorised') + '</td><td class="num">' + money(l.tvl_usd) + '</td><td class="num">' + money(l.mcap_usd) + '</td><td class="num">' + (l.ratio === null ? 'n/a' : l.ratio.toFixed(3)) + '</td></tr>'; });
    html += '</tbody></table>';
    app.innerHTML = html;
  }
  function renderMethod() {
    var top = DATA.rows[0];
    var v = impliedOf(top);
    var html = '<h2 class="sec">Methodology — how the radar scores</h2>' +
      '<div class="grid">' +
      '<div class="card"><h3>1 · Separate the two worlds</h3><p>A protocol is pre-token when its snapshot record carries no market cap, no CoinGecko id and no symbol. Tokened protocols never enter the ranked board; they are the comparables. Excluded from the board: exchanges, bridges, restaked-BTC products, versioned pools (a “V2” of another protocol) and names carrying wrapped, staked or staking. Liquid staking and restaking <em>services</em> are ranked — staking providers routinely issue their own governance token.</p></div>' +
      '<div class="card"><h3>2 · Category ratio from comparables</h3><p>For each category, ratio = median(market cap / TVL) over its tokened protocols, shrunk toward the global median ' + DATA.global_median_ratio.toFixed(4) + ' with a prior weight of ' + M.prior_weight + ', then clamped to [' + M.ratio_min + ', ' + M.ratio_max + ']. A thin category cannot inherit one outlier\u2019s multiple.</p></div>' +
      '<div class="card"><h3>3 · Growth and maturity</h3><p>Growth = 1 + 0.40 × clamp(7-day TVL change, −50%, +100%) / 100. Maturity = 0.75 + 0.25 × min(age, 1095 days) / 1095; a protocol whose listing date is unknown is scored at 365 days. Older, growing protocols score higher.</p></div>' +
      '<div class="card"><h3>4 · Rank and tie-break</h3><p>implied = round(TVL × ratio × growth × maturity). Rows sort by implied value, rank 1 first. If two rows would tie, the lower one is nudged down $1, so the board always ranks. The board holds ' + DATA.board_size + ' rows: all ' + DATA.watchlist_size + ' watchlist protocols plus ' + DATA.early_size + ' early ones the watchlist leaves out, chosen by TVL — including a few above the $50M floor, because the floor is a floor, never a ceiling.</p></div></div>' +
      '<h2 class="sec">Worked example — rank #1, ' + esc(top.name) + '</h2><div class="calc">implied = ' + money(top.tvl_usd) + ' (TVL) × ' + top.ratio.toFixed(4) + ' (' + esc(top.ratio_category) + ' ratio) × ' + v.growthMult.toFixed(4) + ' (growth ' + pct(top.change_7d) + ') × ' + v.ageMult.toFixed(4) + ' (maturity, ' + age(top.age_days) + ') = <strong class="val">' + money(top.implied_value_usd) + '</strong></div>' +
      '<h2 class="sec">What this radar does not claim</h2><p>It does not predict whether or when any protocol issues a token, and it invents no token price. “Records no token” describes the DefiLlama record, not the world. Farm plans are a starting point: check the protocol\u2019s own pages, mind gas and smart-contract risk, and never pay to claim.</p>' +
      '<h2 class="sec">Data</h2><p>Snapshot: ' + esc(DATA.source) + '. As of ' + esc(DATA.as_of) + '. ' + DATA.rows.length + ' ranked rows from 758 protocols at or above $5M TVL; watchlist floor $50,000,000. Model version ' + esc(M.version) + '.</p>';
    app.innerHTML = html;
  }
  function render() {
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === state.tab); });
    document.getElementById('controls').style.display = state.tab === 'board' ? 'flex' : 'none';
    document.getElementById('extra').hidden = true;
    if (state.tab === 'live') { document.getElementById('count').textContent = ''; renderLive(); }
    else if (state.tab === 'method') { document.getElementById('count').textContent = ''; renderMethod(); }
    else renderBoard();
    renderDetail();
    app.setAttribute('aria-busy', 'false');
  }
  function fillSelects() {
    var cats = [], chains = [];
    DATA.rows.forEach(function (r) {
      if (cats.indexOf(r.category || 'Uncategorised') < 0) cats.push(r.category || 'Uncategorised');
      (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
    });
    cats.sort(); chains.sort();
    var cs = document.getElementById('category'), hs = document.getElementById('chain');
    cs.innerHTML = '<option value="all">All categories</option>';
    hs.innerHTML = '<option value="all">All chains</option>';
    cats.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; cs.appendChild(o); });
    chains.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; hs.appendChild(o); });
    cs.value = state.category; hs.value = state.chain;
    document.getElementById('q').value = state.q;
    document.getElementById('status').value = state.status;
    document.getElementById('sort').value = state.sort;
  }
  function afterStateChange() {
    // A shared link straight to a protocol opens on its detail view; any
    // other link opens at the top of the board.
    if (state.p) { var d = document.getElementById('detail'); if (d && !d.hidden) d.scrollIntoView({ block: 'start' }); }
    else window.scrollTo(0, 0);
  }
  function init() {
    readHash();
    document.getElementById('asof').textContent = DATA.as_of;
    document.getElementById('chips').innerHTML =
      '<span class="chip"><b>' + DATA.board_size + '</b> ranked</span>' +
      '<span class="chip"><b>' + DATA.watchlist_size + '</b> watchlist</span>' +
      '<span class="chip"><b>' + DATA.early_size + '</b> early</span>' +
      '<span class="chip"><b>' + DATA.live_size + '</b> launched comparables</span>' +
      '<span class="chip">as of <b>' + esc(DATA.as_of) + '</b></span>';
    fillSelects();
    document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; writeHash(); renderBoard(); });
    document.getElementById('category').addEventListener('change', function (e) { state.category = e.target.value; writeHash(); renderBoard(); });
    document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; writeHash(); renderBoard(); });
    document.getElementById('status').addEventListener('change', function (e) { state.status = e.target.value; writeHash(); renderBoard(); });
    document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; writeHash(); renderBoard(); });
    document.querySelectorAll('#tabs button').forEach(function (b) { b.addEventListener('click', function () { state.tab = b.getAttribute('data-tab'); writeHash(); render(); }); });
    window.addEventListener('hashchange', function () { readHash(); fillSelects(); render(); afterStateChange(); });
    render();
    afterStateChange();
  }
  init();
})();
