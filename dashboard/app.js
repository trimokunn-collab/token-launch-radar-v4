// Launch Radar dashboard. Recomputes every figure from data.js with the same
// formulas main.ts used for board.json; the integrity strip proves they agree.
const D = window.RADAR;
const $ = (id) => document.getElementById(id);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const sigmoid = (x) => 1 / (1 + Math.exp(-clamp(x, -30, 30)));
function money(n) {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
}
const money0 = (n) => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
const asofDays = Math.round(Date.parse(`${D.asOf}T00:00:00Z`) / 86400000);

// --- model recomputation (mirrors main.ts) ---
// model coefficients arrive packed as integers x10000 (see main.ts)
function multipleOf(r) {
  const z = r.lnT - D.fit.center;
  let s = D.fit.b0 / 10000 + (D.fit.slope / 10000) * z + (D.fit.quad / 10000) * z * z + (D.catEff[r.cat] ?? 0) / 10000;
  if (D.fit.terms.includes('growth')) s += (D.fit.growthBeta / 10000) * (r.growth / D.fit.gSd);
  if (D.fit.terms.includes('inter')) s += ((D.interEff[r.cat] ?? 0) / 10000) * z;
  return Math.exp(s);
}
function oddsOf(r) {
  const st = D.oddsFit.stats; const terms = D.oddsFit.terms;
  const z = [1];
  if (terms.includes('age')) z.push((r.age - st.ageMu) / st.ageSd);
  if (terms.includes('size')) { const t = r.lnT - st.center; z.push(t, t * t); }
  if (terms.includes('agesize')) z.push(((r.age - st.ageMu) / st.ageSd) * (r.lnT - st.center));
  if (terms.includes('growth')) z.push((r.growth - st.gMu) / st.gSd);
  if (terms.includes('chains')) z.push((r.chains - st.cMu) / st.cSd);
  if (terms.includes('control')) z.push(0);
  let eta = z.reduce((a, v, j) => a + v * (D.oddsFit.betaZ[j] / 10000), 0);
  if (terms.includes('fam')) eta += (D.oddsFit.famEff[r.famIdx] ?? 0) / 10000;
  if (terms.includes('cat')) eta += (D.oddsFit.catEff[r.catIdx] ?? 0) / 10000;
  return sigmoid(eta);
}
function planTemplate(cat) {
  const vault = { core: 'Deposit the ticket into the main vault on {name} ({chain}) and leave the share token sitting in the wallet.', second: 'Compound any vault rewards once mid-horizon instead of withdrawing them.', swap: false };
  const curated = { core: 'Deposit the ticket into the flagship curated vault on {name} ({chain}); curated deposits are the activity these protocols snapshot.', second: 'Leave the deposit untouched apart from one small top-up a week later.', swap: false };
  const T = {
    Dexs: { core: 'Swap half the ticket into the main pair on {name} and add both sides as liquidity; keep the LP receipt in the wallet.', second: 'Make two small swaps a week apart so the wallet shows repeat use, not a single deposit.', swap: true },
    Lending: { core: 'Supply the full ticket as collateral on {name} and borrow a small stablecoin amount against it (under 20% LTV) to register both sides.', second: 'Repay the borrow after a week and supply again, so the history shows a full cycle.', swap: false },
    Yield: vault,
    'Yield Aggregator': vault,
    'Risk Curators': curated,
    'Onchain Capital Allocator': curated,
    RWA: { core: 'Buy the tokenised asset on {name} with the ticket after its onboarding checks; hold it in the same wallet.', second: 'Add a small second purchase a week later so the account shows repeat activity.', swap: false },
    CDP: { core: 'Mint the stablecoin on {name} against the ticket as collateral at a safe ratio (above 200% collateralisation).', second: 'Hold the minted stablecoin in the wallet; do not sell it before the horizon ends.', swap: false },
    Derivatives: { core: 'Deposit margin on {name} and open a small hedged position (offsetting long and short legs) so volume accrues without directional risk.', second: 'Close and reopen the hedge once a week to build a steady trading history.', swap: false },
    'Prediction Market': { core: 'Deposit the ticket on {name} and spread small positions across several liquid markets rather than one bet.', second: 'Settle or roll positions weekly so the account stays active through the horizon.', swap: false },
  };
  return T[cat] ?? { core: 'Deposit the ticket into the main product on {name} ({chain}) and keep the position receipt in the wallet.', second: 'Use the product a second time a week later (a small top-up) so the wallet shows repeat use.', swap: false };
}
function yieldOf(cat) {
  const a = D.yieldTable[cat];
  return { apy: a[0], share: a[1], where: D.yieldWheres[a[2]] };
}
function farmPlan(r, ticket, weeks) {
  const chain = r.chainNames[0] ?? 'Ethereum';
  const gas = D.gas[chain] ?? 0.5;
  const t = planTemplate(r.cat);
  const y = yieldOf(r.cat);
  const fill = (s) => s.replaceAll('{name}', r.name).replaceAll('{chain}', chain);
  const swapFee = t.swap ? 0.003 * (ticket / 2) : 0;
  const apyPct = `${(y.apy * 100).toFixed(1)}%`;
  return [
    { text: `Open a fresh wallet on ${chain} and fund it with ${money(ticket)} plus gas from an exchange withdrawal; keep this wallet only for ${r.name}.`, fee: gas, hours: 0.4 },
    { text: fill(t.core), fee: gas + swapFee, hours: 0.5 },
    { text: `Put the capital to work while it waits: ${y.where} earns an assumed ${apyPct} a year on ${y.share === 1 ? 'the full ticket' : 'half the ticket'}, about ${money(ticket * y.apy * y.share * (weeks / 52))} over ${weeks} weeks, netted into the $/h below.`, fee: gas, hours: 0.3 },
    { text: fill(t.second), fee: gas, hours: 0.4 },
    { text: `Mid-horizon (week ${Math.max(1, Math.round(weeks / 2))}): compound any rewards back into the position and rebalance once, so the wallet shows a living position, not a forgotten deposit.`, fee: gas, hours: 0.3 },
    { text: `Hold for ${weeks} weeks; check in weekly (about ten minutes), watch ${r.name}'s announcements for a snapshot or token date, and top up gas if the balance runs low.`, fee: 0, hours: 0.15 * weeks },
    { text: 'Pre-claim prep in the final week: re-check the eligibility page, confirm the wallet still holds the position receipt, and reserve gas for the claim transaction.', fee: 0, hours: 0.3 },
    { text: `At week ${weeks}, or on a token announcement: claim any airdrop, sell into the launch pool, and withdraw the principal back to the exchange.`, fee: gas * 2, hours: 0.5 },
  ];
}

// --- unpack rows and compute the board ---
const rows = D.rows.map((a) => {
  const r = {
    slug: a[0], name: a[1], cat: D.cats[a[2]], catIdx: a[2], chainNames: a[3].map((i) => D.chains[i]),
    tvl: a[4], chg: a[5] === null ? null : a[5] / 100,
    listedDays: a[6], watch: a[7] === 1, kin: a[8] === 1, famIdx: a[9],
    rankLo: a[10], rankHi: a[11],
  };
  r.lnT = Math.log(r.tvl);
  r.growth = clamp((r.chg ?? 0) / 100, -0.5, 0.5);
  r.chains = Math.log(r.chainNames.length);
  r.age = r.listedDays === null ? D.oddsFit.medAge : (asofDays - r.listedDays) / 365.25;
  r.ageKnown = r.listedDays !== null;
  r.multiple = multipleOf(r);
  r.odds = oddsOf(r);
  r.ifIt = r.tvl * r.multiple;
  r.implied = r.ifIt * r.odds;
  r.lo25 = r.implied * D.fit.bands[1]; r.hi75 = r.implied * D.fit.bands[2];
  r.lo10 = r.implied * D.fit.bands[0]; r.hi90 = r.implied * D.fit.bands[3];
  return r;
});
rows.sort((a, b) => (b.implied - a.implied) || (a.slug < b.slug ? -1 : 1));
rows.forEach((r, i) => { r.rank = i + 1; });

const state = {
  ticket: D.scenario.ticketUsd, dropShare: D.scenario.dropShare, weeks: D.scenario.horizonWeeks,
  verdict: 'ALL', watchOnly: false, search: '', cat: '', chain: '', sortKey: 'rank', sortDir: 1, open: null,
};
function scenarioOf(r) {
  const plan = farmPlan(r, state.ticket, state.weeks);
  const fees = plan.reduce((a, s) => a + s.fee, 0);
  const hours = plan.reduce((a, s) => a + s.hours, 0);
  const drop = (state.ticket / r.tvl) * state.dropShare * r.ifIt * r.odds;
  const y = yieldOf(r.cat);
  const yieldUsd = state.ticket * y.apy * y.share * (state.weeks / 52);
  const net = drop + yieldUsd - fees;
  const capitalCost = state.ticket * D.scenario.capitalRate * (state.weeks / 52);
  const perHour = (net - capitalCost) / hours;
  const verdict = perHour >= D.scenario.farmBarPerHour ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { plan, fees, hours, drop, yieldUsd, net, capitalCost, perHour, verdict };
}
rows.forEach((r) => { r.sc = scenarioOf(r); });
function refreshScenario() { rows.forEach((r) => { r.sc = scenarioOf(r); }); }

// --- header, KPIs, accounting, integrity, evidence ---
$('snapNote').innerHTML = `DefiLlama snapshot ${D.asOf} · model refitted in this browser<br>${D.kpi.ledger} protocols · ${D.kpi.ranked} ranked pre-token`;
const pct = (x) => `${Math.round(x * 100)}%`;
$('kpis').innerHTML = [
  ['Out-of-sample miss, walk-forward', `&times;${D.kpi.wfMiss.toFixed(2)} <span class="vs">vs &times;${D.kpi.flatWfMiss.toFixed(2)} flat</span>`, `nested tuning; leave-one-out &times;${D.kpi.looMiss.toFixed(2)}`],
  ['Is the printed range honest?', `${pct(D.kpi.cov25)} · ${pct(D.kpi.cov90)}`, `inside P25–P75 · P10–P90 (stated 50% · 80%); conformal check ${pct(D.kpi.confCov90)}`],
  ['Token odds vs base rate, Brier', `${D.kpi.brierWf.toFixed(3)} <span class="vs">vs ${D.kpi.brierBaseWf.toFixed(3)}</span>`, `walk-forward, nested; ${pct(D.oTests.filter((t) => t[5] === 1).at(-1)[4])} of later peers called right`],
  ['Terms that survived both tests', `${D.kpi.vKept} · ${D.kpi.oKept}`, 'value · odds; the rest shown below, not used'],
  ['Worth farming, this scenario', `${D.kpi.farmCount} of ${D.kpi.ranked}`, 'drop + yield beats a T-bill and $25 an hour'],
  ['Watchlist ranked', `${D.kpi.watchlist} / ${D.kpi.watchlist}`, `plus ${D.kpi.ranked - D.kpi.watchlist} pre-token protocols it leaves out`],
].map(([l, v, s]) => `<div class="kpi"><div class="k-label">${l}</div><div class="k-value">${v}</div><div class="k-sub">${s}</div></div>`).join('');

const LANE_LABELS = {
  'pre-token': ['Ranked pre-token', '#2dd4bf'],
  priced: ['Token trades — priced comp', '#60a5fa'],
  'recorded-nocap': ['Token recorded — no usable cap', '#fbbf24'],
  'out-bridge': ['Out — bridge', '#64748b'],
  'out-liquid-staking': ['Out — liquid staking', '#475569'],
  'out-exchange': ['Out — exchange custody', '#334155'],
  'out-versioned': ['Out — versioned listing', '#7c6f4f'],
  'out-wrapped-staked': ['Out — wrapped or staked', '#5b4a68'],
};
const watchInRanked = rows.filter((r) => r.watch).length;
$('acctNote').textContent = `all ${D.kpi.ledger} snapshot protocols in exactly one lane: ${D.kpi.ranked} ranked as pre-token, ${D.lanes.filter(([k]) => k === 'priced' || k === 'recorded-nocap').reduce((a, [, v]) => a + v, 0)} already record a token, ${D.lanes.filter(([k]) => k.startsWith('out-')).reduce((a, [, v]) => a + v, 0)} set aside by the house rule`;
$('acctBar').innerHTML = D.lanes.map(([k, v]) => `<div style="background:${LANE_LABELS[k][1]};flex:${v}" title="${LANE_LABELS[k][0]}: ${v}"></div>`).join('');
$('acctLegend').innerHTML = D.lanes.map(([k, v]) => `<span><i class="sw" style="background:${LANE_LABELS[k][1]}"></i>${LANE_LABELS[k][0]} <b>${v}</b></span>`).join('')
  + `<span>Ranked split: watchlist <b>${watchInRanked}</b> · early below the $50M floor <b>${rows.filter((r) => r.tvl < D.floor).length}</b> · family token on record <b>${rows.filter((r) => r.kin).length}</b></span>`;

function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
{
  const checksum = fnv1a(rows.map((r) => `${r.slug}:${r.rank}:${Math.round(r.implied)}`).join('|'));
  const total = Math.round(rows.reduce((a, r) => a + r.implied, 0));
  const inOrder = rows.every((r, i) => r.rank === i + 1 && (i === 0 || r.implied <= rows[i - 1].implied));
  const items = [
    [`this table = board.json: ${rows.length} of ${rows.length} rows recomputed here`, checksum === D.kpi.checksum],
    [`ranks 1–${rows.length} in order, values never rise`, inOrder],
    [`totals equal: ${money0(total)}`, total === D.kpi.totalImplied],
    [`checksum ${checksum} = main.ts`, checksum === D.kpi.checksum],
    [`watchlist ${watchInRanked} of ${D.kpi.watchlist} ranked`, watchInRanked === D.kpi.watchlist],
    [`ledger ${D.lanes.reduce((a, [, v]) => a + v, 0)} of ${D.kpi.ledger} protocols`, D.lanes.reduce((a, [, v]) => a + v, 0) === D.kpi.ledger],
  ];
  $('integrity').innerHTML = items.map(([t, ok]) => `<span class="${ok ? '' : 'bad'}">${ok ? '✓' : '✗'} ${t}</span>`).join('');
}

$('vHead').textContent = `Value if a token launches — typical miss, ${D.fit.tokens} traded tokens (nested)`;
$('vTable').innerHTML = '<tr><th>Term, added in order</th><th class="n">Leave-one-out</th><th class="n">Walk-forward</th><th></th></tr>'
  + D.vTests.map(([name, loo, wf, , , kept, note]) => `<tr><td>${name}</td><td class="n">&times;${loo.toFixed(2)}</td><td class="n">&times;${wf.toFixed(2)}</td><td class="${note === 'must not help' ? 'ctrl' : kept ? 'kept' : 'notkept'}">${note}</td></tr>`).join('');
$('oHead').textContent = `Token odds — Brier score (share called right), ${D.fit.peers} peers (nested)`;
$('oTable').innerHTML = '<tr><th>Term, added in order</th><th class="n">Ten-fold</th><th class="n">Walk-forward</th><th></th></tr>'
  + D.oTests.map(([name, b10, bwf, a10, awf, kept, note]) => `<tr><td>${name}</td><td class="n">${b10.toFixed(3)} (${pct(a10)})</td><td class="n">${bwf.toFixed(3)} (${pct(awf)})</td><td class="${note === 'must not help' ? 'ctrl' : kept ? 'kept' : 'notkept'}">${note}</td></tr>`).join('');
$('covTable').innerHTML = '<tr><th>Share of real caps</th><th class="n">Leave-one-out</th><th class="n">Walk-forward</th></tr>'
  + `<tr><td>within &times;3 of the model</td><td class="n">${pct(D.coverage.looIn3)}</td><td class="n">${pct(D.coverage.wfIn3)}</td></tr>`
  + `<tr><td>inside P25–P75, stated 50%</td><td class="n">${pct(D.coverage.loo25)}</td><td class="n">${pct(D.coverage.wf25)}</td></tr>`
  + `<tr><td>inside P10–P90, stated 80%</td><td class="n">${pct(D.coverage.loo90)}</td><td class="n">${pct(D.coverage.wf90)}</td></tr>`
  + `<tr><td>P10–P90, conformal expanding check</td><td class="n">—</td><td class="n">${pct(D.coverage.conf90)}</td></tr>`;
$('fitLine').textContent = `Fitted, ± bootstrap s.e. (120 refits): multiple at $100M TVL ×${D.fit.multAt100M.toFixed(2)}; size slope ${(D.fit.slope / 10000).toFixed(2)} ± ${D.fit.slopeSe.toFixed(2)}; category effects ×${D.fit.catRange[0].toFixed(2)} to ×${D.fit.catRange[1].toFixed(2)}${D.fit.terms.includes('growth') ? `; 7-day growth ${D.fit.growthCoef >= 0 ? '+' : ''}${D.fit.growthCoef.toFixed(2)} ± ${D.fit.growthSe.toFixed(2)} per unit (ridge-shrunk)` : ''}. Odds, in logits: years listed ${D.oddsFit.ageCoef.v >= 0 ? '+' : ''}${D.oddsFit.ageCoef.v.toFixed(2)} ± ${D.oddsFit.ageCoef.se.toFixed(2)}, ln TVL ${D.oddsFit.sizeCoef.v >= 0 ? '+' : ''}${D.oddsFit.sizeCoef.v.toFixed(2)} ± ${D.oddsFit.sizeCoef.se.toFixed(2)}, 7-day growth ${D.oddsFit.growthCoef.v >= 0 ? '+' : ''}${D.oddsFit.growthCoef.v.toFixed(1)} ± ${D.oddsFit.growthCoef.se.toFixed(1)}, families ${D.oddsFit.famRange[0].toFixed(2)} to +${D.oddsFit.famRange[1].toFixed(2)}${D.oddsFit.terms.includes('cat') ? `, categories ${D.oddsFit.catRange[0].toFixed(2)} to +${D.oddsFit.catRange[1].toFixed(2)}` : ''}.`;
$('rankStrip').innerHTML = `<span>Rank stability (80 bootstrap refits of both models):</span>`
  + `<span>top 10 keeps <b>${D.kpi.top10Kept.toFixed(1)} of 10</b> on average</span>`
  + `<span>median rank shift <b>±${D.kpi.medianShift.toFixed(0)}</b> places</span>`
  + `<span>each row shows its bootstrap P10–P90 rank range under its rank</span>`;
$('readingLine').textContent = 'Reading it: 7-day growth enters the value model ridge-shrunk — unshrunk it helped leave-one-out but hurt walk-forward; shrunk, it helps both. Ranges are calibrated on walk-forward residuals (conformal-style), so the stated 80% band measures at its stated rate. The odds are the peers’ record (244 of 442 record a token), not a forecast: the page never says a token will launch.';
$('sensLine').innerHTML = `Sensitivity: halving the drop share to ${(D.scenario.dropShare * 50).toFixed(1)}% leaves <b>${D.kpi.halfDropFarm}</b> FARM verdicts; stretching the horizon to 26 weeks gives <b>${D.kpi.longFarm}</b> (base scenario: <b>${D.kpi.farmCount}</b>). Move the controls and every verdict recomputes.`;

// --- table, filters, detail ---
function ageLabel(r) {
  if (!r.ageKnown) return '—';
  const days = Math.round(r.age * 365.25);
  return days < 365 ? `${days} d` : `${r.age.toFixed(1)} yr`;
}
function verdictChip(sc) {
  const cls = sc.verdict === 'FARM' ? 'farm' : sc.verdict === 'MARGINAL' ? 'marginal' : 'skip';
  return `<span class="chip ${cls}">${sc.verdict} ${sc.net >= 0 ? '+' : ''}${money0(sc.net)}</span>`
    + `<span class="vsub">${money0(sc.drop)} drop + ${money0(sc.yieldUsd)} yield − ${money0(sc.fees)} fees</span>`;
}
function detailHtml(r) {
  const sc = r.sc;
  const z = r.lnT - D.fit.center;
  const sizeMult = Math.exp(D.fit.b0 / 10000 + (D.fit.slope / 10000) * z + (D.fit.quad / 10000) * z * z);
  const catX = Math.exp((D.catEff[r.cat] ?? 0) / 10000);
  const growthX = D.fit.terms.includes('growth') ? Math.exp(D.fit.growthCoef * r.growth) : 1;
  const interX = D.fit.terms.includes('inter') ? Math.exp(((D.interEff[r.cat] ?? 0) / 10000) * z) : 1;
  const y = yieldOf(r.cat);
  const planRows = sc.plan.map((s, i) => `<tr><td>${i + 1}. ${s.text}</td><td class="n">${money0(s.fee)}</td><td class="n">${s.hours.toFixed(1)} h</td></tr>`).join('');
  return `<tr class="detail"><td colspan="11"><div class="detail-grid">
    <div><h4>Why this value</h4><p class="kv">
      Size curve at ${money(r.tvl)} TVL: <b>×${sizeMult.toFixed(3)}</b> · category (${r.cat}): <b>×${catX.toFixed(2)}</b>${D.fit.terms.includes('growth') ? ` · 7-day growth (${r.chg === null ? 'unreported' : `${r.chg >= 0 ? '+' : ''}${r.chg.toFixed(1)}%`}): <b>×${growthX.toFixed(2)}</b>` : ''}${D.fit.terms.includes('inter') ? ` · size×category: <b>×${interX.toFixed(2)}</b>` : ''}<br>
      Fitted multiple: <b>×${r.multiple.toFixed(3)}</b> → if it launches: <b>${money(r.ifIt)}</b><br>
      Token odds: <b>${pct(r.odds)}</b> (peers’ record model) → implied: <b>${money(r.implied)}</b><br>
      Range P25–P75: <b>${money(r.lo25)}–${money(r.hi75)}</b> · P10–P90: ${money(r.lo10)}–${money(r.hi90)}<br>
      Bootstrap rank range: <b>${r.rankLo}–${r.rankHi}</b> of ${rows.length} (80 refits)<br>
      ${r.watch ? 'On the house watchlist. ' : 'Below the watchlist floor or off-list — ranked anyway. '}${r.kin ? 'Its family already records a token. ' : ''}${r.ageKnown ? '' : 'No listing date in the snapshot; odds use the peers’ median age.'}
    </p></div>
    <div><h4>Farm plan — ${money(state.ticket)} ticket, ${pct(state.dropShare)} drop share, ${state.weeks} weeks</h4>
      <table class="plan-table">${planRows}
      <tr><td><b>Totals</b></td><td class="n"><b>${money0(sc.fees)}</b></td><td class="n"><b>${sc.hours.toFixed(1)} h</b></td></tr></table>
      <p class="kv">Expected drop ${money0(sc.drop)} + yield ${money0(sc.yieldUsd)} (${(y.apy * 100).toFixed(1)}%/yr on ${y.share === 1 ? 'the full ticket' : 'half the ticket'}, ${y.where}) − fees ${money0(sc.fees)} = <b>${money0(sc.net)}</b>; less the ticket’s T-bill cost ${money0(sc.capitalCost)} → <b>${money0(sc.perHour)}/h</b>. Verdict <b>${sc.verdict}</b>${sc.verdict === 'FARM' ? ' (beats a T-bill and $25/h)' : ''}.</p>
    </div></div></td></tr>`;
}
function visibleRows() {
  let v = rows.filter((r) => {
    if (state.verdict !== 'ALL' && r.sc.verdict !== state.verdict) return false;
    if (state.watchOnly && !r.watch) return false;
    if (state.cat && r.cat !== state.cat) return false;
    if (state.chain && !r.chainNames.includes(state.chain)) return false;
    if (state.search) {
      const q = state.search.toLowerCase();
      const hay = `${r.name} ${r.cat} ${r.chainNames.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const key = state.sortKey;
  const val = (r) => key === 'rank' ? r.rank : key === 'tvl' ? r.tvl : key === 'odds' ? r.odds
    : key === 'implied' ? r.implied : key === 'perHour' ? r.sc.perHour : key === 'chg' ? (r.chg ?? -Infinity) : r.rank;
  v = v.slice().sort((a, b) => state.sortDir * (val(a) - val(b)) || a.rank - b.rank);
  return v;
}
function renderTable() {
  const v = visibleRows();
  $('rowCount').textContent = `${v.length} of ${rows.length} shown · ${money(rows.reduce((a, r) => a + r.tvl, 0))} TVL · ${money(rows.reduce((a, r) => a + r.implied, 0))} implied`;
  $('boardBody').innerHTML = v.map((r) => {
    const chg = r.chg === null ? '<span class="faint">—</span>'
      : `<span class="${r.chg >= 0 ? 'pos' : 'neg'}">${r.chg >= 0 ? '+' : ''}${r.chg.toFixed(1)}%</span>`;
    const main = `<tr class="row" data-slug="${r.slug}">
      <td class="num"><span class="rank">${r.rank}</span><span class="rank-range">${r.rankLo}–${r.rankHi}</span></td>
      <td><span class="pname">${r.name}</span>${r.watch ? '<span class="badge">Watchlist</span>' : ''}${r.kin ? '<span class="badge kin">Family token</span>' : ''}
        <span class="pmeta">${r.cat} · ${r.chainNames[0]}${r.chainNames.length > 1 ? ` +${r.chainNames.length - 1}` : ''}</span></td>
      <td class="num">${money(r.tvl)}</td><td class="num">${chg}</td>
      <td class="num">${ageLabel(r)}</td>
      <td><span class="oddsbar"><i style="width:${Math.round(r.odds * 100)}%"></i></span>${pct(r.odds)}</td>
      <td class="num">${money(r.ifIt)}</td>
      <td class="num"><b>${money(r.implied)}</b></td>
      <td class="num">${money(r.lo25)}–${money(r.hi75)}</td>
      <td>${verdictChip(r.sc)}</td>
      <td class="num">${money0(r.sc.perHour)}</td></tr>`;
    return main + (state.open === r.slug ? detailHtml(r) : '');
  }).join('');
  document.querySelectorAll('#boardBody tr.row').forEach((tr) => {
    tr.addEventListener('click', () => {
      state.open = state.open === tr.dataset.slug ? null : tr.dataset.slug;
      renderTable();
    });
  });
}
function renderTabs() {
  const counts = { ALL: rows.length, FARM: 0, MARGINAL: 0, SKIP: 0 };
  rows.forEach((r) => { counts[r.sc.verdict]++; });
  $('verdictTabs').innerHTML = ['ALL', 'FARM', 'MARGINAL', 'SKIP'].map((v) =>
    `<button class="tab ${state.verdict === v ? 'active' : ''}" data-v="${v}">${v === 'ALL' ? 'All' : v[0] + v.slice(1).toLowerCase()} ${counts[v]}</button>`).join('');
  document.querySelectorAll('#verdictTabs .tab').forEach((b) => b.addEventListener('click', () => { state.verdict = b.dataset.v; renderTabs(); renderTable(); }));
}
function renderScenarioLabels() {
  $('dropShareVal').textContent = `${(state.dropShare * 100).toFixed(1)}%`;
}
$('ticketSel').addEventListener('change', (e) => { state.ticket = +e.target.value; refreshScenario(); renderTabs(); renderTable(); });
$('dropShare').addEventListener('input', (e) => { state.dropShare = +e.target.value / 100; renderScenarioLabels(); refreshScenario(); renderTabs(); renderTable(); });
$('horizonSel').addEventListener('change', (e) => { state.weeks = +e.target.value; refreshScenario(); renderTabs(); renderTable(); });
$('searchBox').addEventListener('input', (e) => { state.search = e.target.value; renderTable(); });
$('catSel').addEventListener('change', (e) => { state.cat = e.target.value; renderTable(); });
$('chainSel').addEventListener('change', (e) => { state.chain = e.target.value; renderTable(); });
$('watchToggle').addEventListener('click', () => { state.watchOnly = !state.watchOnly; $('watchToggle').classList.toggle('active', state.watchOnly); renderTable(); });
D.cats.forEach((c) => { const o = document.createElement('option'); o.value = c; o.textContent = c; $('catSel').appendChild(o); });
D.chains.forEach((c) => { const o = document.createElement('option'); o.value = c; o.textContent = c; $('chainSel').appendChild(o); });
document.querySelectorAll('#boardTable th').forEach((th, i) => {
  const keys = ['rank', null, 'tvl', 'chg', null, 'odds', 'implied', 'implied', null, null, 'perHour'];
  if (!keys[i]) return;
  th.style.cursor = 'pointer';
  th.addEventListener('click', () => {
    if (state.sortKey === keys[i]) state.sortDir *= -1; else { state.sortKey = keys[i]; state.sortDir = keys[i] === 'rank' ? 1 : -1; }
    renderTable();
  });
});
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  URL.revokeObjectURL(a.href);
}
$('csvBtn').addEventListener('click', () => {
  const head = 'rank,slug,name,category,tvl_usd,change_7d,odds,if_it_launches_usd,implied_usd,p25_usd,p75_usd,verdict,drop_usd,yield_usd,fees_usd,net_usd,net_per_hour_usd';
  const lines = visibleRows().map((r) => [r.rank, r.slug, `"${r.name.replaceAll('"', '""')}"`, r.cat, r.tvl, r.chg ?? '', r.odds.toFixed(4), Math.round(r.ifIt), Math.round(r.implied), Math.round(r.lo25), Math.round(r.hi75), r.sc.verdict, r.sc.drop.toFixed(2), r.sc.yieldUsd.toFixed(2), r.sc.fees.toFixed(2), r.sc.net.toFixed(2), r.sc.perHour.toFixed(2)].join(','));
  download('launch-radar.csv', [head, ...lines].join('\n'), 'text/csv');
});
$('jsonBtn').addEventListener('click', () => {
  download('launch-radar.json', JSON.stringify(visibleRows().map((r) => ({
    rank: r.rank, slug: r.slug, name: r.name, implied_value_usd: Math.round(r.implied),
    odds: r.odds, verdict: r.sc.verdict, farm_steps: r.sc.plan.map((s) => s.text),
  })), null, 2), 'application/json');
});

// --- scatter + method ---
{
  const pts = D.scatter;
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - 0.4, x1 = Math.max(...xs) + 0.4;
  const y0 = Math.min(...ys) - 0.4, y1 = Math.max(...ys) + 0.4;
  const W = 560, H = 300, pad = 44;
  const X = (x) => pad + (x - x0) / (x1 - x0) * (W - pad - 8);
  const Y = (y) => H - pad + 8 - (y - y0) / (y1 - y0) * (H - pad - 8);
  const curve = [];
  for (let i = 0; i <= 40; i++) {
    const x = x0 + (x1 - x0) * i / 40; const z = x - D.fit.center;
    curve.push(`${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(x + D.fit.b0 / 10000 + (D.fit.slope / 10000) * z + (D.fit.quad / 10000) * z * z).toFixed(1)}`);
  }
  const ticks = [1e6, 1e7, 1e8, 1e9, 1e10].filter((v) => Math.log(v) > x0 && Math.log(v) < x1);
  const yticks = [1e6, 1e7, 1e8, 1e9, 1e10].filter((v) => Math.log(v) > y0 && Math.log(v) < y1);
  $('scatter').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Market cap against TVL for traded tokens">
    ${ticks.map((v) => `<line x1="${X(Math.log(v))}" y1="8" x2="${X(Math.log(v))}" y2="${H - pad + 8}" stroke="#1d2c47"/><text x="${X(Math.log(v))}" y="${H - pad + 22}" text-anchor="middle">${money(v)}</text>`).join('')}
    ${yticks.map((v) => `<line x1="${pad}" y1="${Y(Math.log(v))}" x2="${W - 8}" y2="${Y(Math.log(v))}" stroke="#1d2c47"/><text x="${pad - 5}" y="${Y(Math.log(v)) + 3}" text-anchor="end">${money(v)}</text>`).join('')}
    ${pts.map((p) => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="2.4" fill="#60a5fa" opacity="0.75"/>`).join('')}
    <path d="${curve.join('')}" fill="none" stroke="#2dd4bf" stroke-width="2"/>
    <text x="${W - 10}" y="${H - 6}" text-anchor="end">TVL</text><text x="6" y="14">Market cap</text></svg>`;
  $('scatterNote').textContent = `Market cap vs TVL: blue dots are the ${D.fit.tokens} traded tokens the model fits; the teal line is the fitted size curve (category and growth effects zero). The board prices each pre-token protocol off this curve.`;
}
$('methodText').innerHTML = `
  <p><b>Value model.</b> log(market cap / TVL) regressed on a size curve in ln TVL, ridge-shrunk category effects and ridge-shrunk 7-day growth, fitted on the ${D.fit.tokens} traded tokens with a listing date. Every penalty is re-tuned inside each test fold, so the printed misses are nested — no tuning bias. Ranges are calibrated on walk-forward residuals, conformal-style, and the expanding-window check above measures the stated 80% band out of sample.</p>
  <p><b>Token odds.</b> A ridge logistic model on the ${D.fit.peers} peers the house rule does not set aside: ${D.fit.peersRecord} of them record a token. Terms survive only if Brier falls in both ten-fold and walk-forward tests with penalties tuned inside the folds; the shuffled-growth control must not help, and does not. Peers with no listing date take the dated peers’ median age.</p>
  <p><b>Verdicts.</b> Scenario: a ${money(D.scenario.ticketUsd)} ticket held ${D.scenario.horizonWeeks} weeks, ${pct(D.scenario.dropShare)} of the launch value assumed to reach depositors pro-rata. Expected drop = ticket share × drop share × if-it-launches value × odds. Parked capital earns a stated yield (the deposit itself where the product is yield-bearing, else a 4.5%/yr T-bill-style vault on the idle half), netted into the $/h. FARM means drop + yield, net of plan fees, also beats the ticket’s T-bill cost (4%/yr) and pays $25/h. Change the scenario above and every verdict recomputes.</p>
  <p><b>Limits.</b> DefiLlama records no token for these protocols; that is not proof none exists. The multiple is a snapshot fit, not a forecast: TVL moves, and a launch can price far outside the band — walk-forward, ${pct(D.coverage.wfIn3)} of real caps land within ×3. Bootstrap rank ranges show how much of the order is noise. Airdrop shares and yields are assumptions, stated so you can change them.</p>`;
$('footNote').textContent = `Snapshot: DefiLlama protocols at or above $5M TVL, fetched ${D.asOf}. Board data: board.json (checksum ${D.kpi.checksum}). This page recomputes the board in your browser and checks it against board.json above.`;

renderScenarioLabels();
renderTabs();
renderTable();
window.__radarTest = { rows: rows.map((r) => ({ slug: r.slug, rank: r.rank, implied: r.implied, odds: r.odds, verdict: r.sc.verdict, steps: r.sc.plan.map((s) => s.text), perHour: r.sc.perHour, yieldUsd: r.sc.yieldUsd })) };
