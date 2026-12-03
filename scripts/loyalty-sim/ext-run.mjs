#!/usr/bin/env node
// Revised loyalty simulation (founder direction of December 3, section 7, and
// the supplementary clarifications): compares EA, EB1, EB2, EC and ED.
//   node scripts/loyalty-sim/ext-run.mjs [--seed 20261203] [--members 1000] [--days 84]
// Prints the Markdown tables in docs/sp-mvp-ext-001/06-LOYALTY-REWARDS.md
// (section X). Deterministic for a seed. ILLUSTRATIVE, UNAPPROVED values;
// simulated points, no money.

import {
  ALTERNATIVES,
  EB2,
  ED,
  INTEGRITY_CORE,
  EMERGENCY_CEILINGS,
  EMERGENCY_CEILINGS_BONUS_PAUSE,
  EMERGENCY_HALF_BASE,
  PROGRESSION_INTRO,
  PROGRESSION_INTRO2,
  PROGRESSION_FOUR_WEEKS,
} from './ext-configs.mjs';
import { buildExtWorld, runExt, RESPONSE_NONE, RESPONSE_MODERATE, RESPONSE_STRONG } from './ext-world.mjs';
import { summarizeExt, slotValue, PATTERNS } from './ext-metrics.mjs';
import { median } from './metrics.mjs';
import { MONETIZATION, POINT_VALUES, monetize, incremental, scaleDistribution, samplesFrom } from './ext-economics.mjs';
import { SCENARIOS, runScenario, SCENARIO_DAYS } from './ext-scenarios.mjs';

const f0 = (n) => (n == null || Number.isNaN(n) ? 'n/a' : Math.round(n).toLocaleString('en-US'));
const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
const f2 = (n) => (Math.round(n * 100) / 100).toFixed(2);
const pct = (n) => `${(Math.round(n * 1000) / 10).toFixed(1)}%`;
const usd = (n) => `$${n < 0 ? '-' : ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const usd2 = (n) => (Math.abs(n) > 0 && Math.abs(n) < 0.1 ? `$${n.toFixed(4)}` : `$${f2(n)}`);
const f3 = (n) => n.toFixed(3);
const ratio = (a, b) => (b > 0 ? `${f1(a / b)} to 1` : 'n/a');
const table = (head, rows) => {
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
};

// Points-only creator choice: points-sensitive members compare the points a
// several-a-day creator's slot would give them with the low-frequency
// creator they chose, over 8 weeks, net of the slot cooldown and the restart
// of Boost status. They swap (at most 2) when the gain exceeds their own
// threshold (10% to 50% of their weekly points). By construction these swaps
// are made for points alone: the upper bound of the risk, not a forecast.
export function swapPlan(world, cfg) {
  const sv = Object.fromEntries(['weekly', 'three', 'daily', 'several'].map((t) => [t, slotValue(cfg, PATTERNS[t]).perWeek]));
  const severalIds = world.creators.filter((c) => c.kind === 'normal' && c.type === 'several').map((c) => c.id);
  const plan = new Map();
  for (const m of world.members) {
    if (!m.pointsSensitive) continue;
    const types = m.clique.map((id) => world.byId.get(id)?.type).filter((t) => sv[t] !== undefined);
    const weekly = types.reduce((s, t) => s + m.consume * sv[t], 0);
    if (weekly <= 0) continue;
    const swaps = [];
    const taken = new Set(m.clique);
    for (const id of m.clique) {
      if (swaps.length >= 2) break;
      const t = world.byId.get(id)?.type;
      if (t !== 'weekly' && t !== 'three') continue;
      const gain = 8 * m.consume * (sv.several - sv[t]) - (cfg.cooldownDays / 7) * m.consume * sv[t] - m.consume * sv[t];
      if (gain / (8 * weekly) <= m.swapThreshold) continue;
      const add = severalIds.find((x) => !taken.has(x));
      if (!add) break;
      taken.add(add);
      swaps.push({ day: 28, remove: id, add });
    }
    if (swaps.length) plan.set(m.id, swaps);
  }
  return { plan, sv };
}

export function simulateExt({ seed = 20261203, members = 1000, days = 84, light = false } = {}) {
  const world = buildExtWorld({ seed, members });
  // Keeps only the summary and a few derived measures: full runs are large.
  const run = (cfg, w = world, opts = {}, d = days) => {
    const r = runExt(w, cfg, d, opts);
    const x = {
      reachAll: reachAll(r),
      reachReturningPlus: reachKind(r, 'returning', 2),
      addsRefused: [...r.log.addsRefused.values()].reduce((a, b) => a + b, 0),
      cyclerClique: median(r.world.members.filter((m) => m.kind === 'cycler').map((m) => r.engine.clique(m.id).size)),
    };
    return { cfg, s: summarizeExt(r), x };
  };
  const out = { seed, members, days, world };
  out.main = ALTERNATIVES.map((cfg) => run(cfg));
  out.slots = ALTERNATIVES.map((cfg) => ({ cfg, v: Object.fromEntries(Object.entries(PATTERNS).map(([k, p]) => [k, slotValue(cfg, p)])) }));
  out.scenarios = SCENARIOS.map((sc) => ({ sc, by: ALTERNATIVES.map((cfg) => ({ cfg, r: runScenario(sc, cfg) })) }));
  if (light) return out;
  out.core = ALTERNATIVES.map((cfg) => run({ ...cfg, integrity: INTEGRITY_CORE }));
  out.ceilings = ALTERNATIVES.map((cfg) => run({ ...cfg, emergency: EMERGENCY_CEILINGS }));
  out.eb2Emergency = [
    ['Ceilings and bonus pause', EMERGENCY_CEILINGS_BONUS_PAUSE],
    ['Base halved (dynamic issuance control)', EMERGENCY_HALF_BASE],
  ].map(([label, em]) => ({ label, ...run({ ...EB2, emergency: em }) }));
  out.swaps = ALTERNATIVES.map((cfg, i) => {
    const { plan, sv } = swapPlan(world, cfg);
    const after = run(cfg, world, { swaps: plan });
    return { cfg, plan, sv, before: out.main[i], after };
  });
  out.progression = [PROGRESSION_FOUR_WEEKS, PROGRESSION_INTRO2, PROGRESSION_INTRO].map((p) => ({
    p,
    early: run({ ...EB2, progression: p }, world, {}, 28),
    full: p === PROGRESSION_INTRO ? out.main[ALTERNATIVES.indexOf(EB2)] : run({ ...EB2, progression: p }),
  }));
  out.grace = [
    ['Recommended: absence paused (2 in 12 weeks), 2 misses in 6 forgiven, then 2 credits of decay', EB2.grace],
    ['No absence pause, 2 misses in 6 forgiven, then decay', { mode: 'decay', allowedMisses: 2, windowWeeks: 6, decayCredit: 2 }],
    ['No absence pause, 1 miss in 4 forgiven, then decay', { mode: 'decay', allowedMisses: 1, windowWeeks: 4, decayCredit: 2 }],
    ['Strict: any miss resets', { mode: 'reset' }],
  ].map(([label, grace], i) => ({ label, ...(i === 0 ? out.main[ALTERNATIVES.indexOf(EB2)] : run({ ...EB2, grace })) }));
  out.cooldown = [0, 7, 14].map((c) => ({ c, ...(c === 14 ? out.main[ALTERNATIVES.indexOf(EB2)] : run({ ...EB2, cooldownDays: c })) }));
  const wR1 = buildExtWorld({ seed, members, response: RESPONSE_MODERATE });
  const wR2 = buildExtWorld({ seed, members, response: RESPONSE_STRONG });
  out.flywheel = [
    { label: 'ED, no response (baseline)', resp: RESPONSE_NONE, ...out.main[ALTERNATIVES.indexOf(ED)] },
    { label: 'EB2, no response', resp: RESPONSE_NONE, ...out.main[ALTERNATIVES.indexOf(EB2)] },
    ...ALTERNATIVES.filter((c) => c !== ED).map((cfg) => ({ label: `${cfg.id}, moderate response`, resp: RESPONSE_MODERATE, ...run(cfg, wR1) })),
    { label: 'EB2, strong response', resp: RESPONSE_STRONG, ...run(EB2, wR2) },
  ];
  return out;
}

export function reportExt(opts = {}) {
  const sim = simulateExt(opts);
  const { main } = sim;
  const ids = main.map((x) => x.cfg.id);
  const col = (runs, fn) => runs.map((x) => fn(x.s, x));
  const out = [];
  const w = sim.world;
  const count = (k) => w.members.filter((m) => m.kind === k).length;
  out.push(
    `Seed ${sim.seed}, ${sim.days} days, ${w.members.length} member accounts (${count('ordinary')} ordinary, ${count('quiet')} quiet, ${count('high')} high activity, ${count('lowfreq')} low-frequency followers, ${count('highfreq')} high-frequency followers, ${count('returning')} returning, ${count('replayer')} repeat openers; abusive: ${count('fake')} fake, ${count('ring') + count('ringCreator')} in collusion rings, ${count('cycler')} slot cyclers), ${w.creators.length} creators. "Per 30 days" figures use the last 28 days, scaled.`,
  );
  if (!opts.light) {
    out.push(`\n#### X1. Headline comparison (abuse-targeted integrity on, emergency controls off)\n`);
    out.push(
      table(['Measure', ...ids], [
        ['Points per active genuine member per 30 days, median', ...col(main, (s) => f0(s.genuineMedian30))],
        ['Points per active genuine member per 30 days, mean', ...col(main, (s) => f0(s.genuineMean30))],
        ['High activity member per 30 days, median', ...col(main, (s) => f0(s.highMedian30))],
        ['Quiet member per 30 days, median', ...col(main, (s) => f0(s.kindMedian30.quiet))],
        ['Low-frequency follower per 30 days, median', ...col(main, (s) => f0(s.kindMedian30.lowfreq))],
        ['High-frequency follower per 30 days, median', ...col(main, (s) => f0(s.kindMedian30.highfreq))],
        ['Returning member per 30 days, median', ...col(main, (s) => f0(s.kindMedian30.returning))],
        ['Base share of confirmed points', ...col(main, (s) => pct(s.base / Math.max(1, s.total)))],
        [`Total confirmed points, ${sim.days} days`, ...col(main, (s) => f0(s.total))],
        ['Points per active member per 30 days (all accounts)', ...col(main, (s) => f0(s.perActive30))],
        ['Points per creator per 30 days, mean', ...col(main, (s) => f0(s.perCreator30Mean))],
        ['Top 1% share of confirmed points', ...col(main, (s) => pct(s.top1))],
        ['Top 10% share of confirmed points', ...col(main, (s) => pct(s.top10))],
        ['Gini', ...col(main, (s) => f2(s.gini))],
        ['Abusive accounts\' share, confirmed (after holds and reversals)', ...col(main, (s) => pct(s.abusiveShare))],
        ['Abusive accounts\' share, gross (before holds and reversals)', ...col(main, (s) => pct(s.abusiveShareGross))],
        ['Points reversed or withheld after review', ...col(main, (s) => f0(s.reversed))],
        ['Points still pending review on the last day', ...col(main, (s) => f0(s.held))],
        ['Genuine members ever held for review (released)', ...col(main, (s) => `${s.genuineHeld} of ${s.genuineCount}`)],
        ['Genuine members stopped by an ordinary limit at least once', ...col(main, (s) => `${s.genuineLimited} of ${s.genuineCount}`)],
        ['Awards refused by ordinary limits (ED only)', ...col(main, (s) => f0((s.rejections.pair_weekly_cap || 0) + (s.rejections.member_weekly_cap || 0)))],
        ['Second awards for the same member and post', ...col(main, (s) => f0(s.duplicateAwards))],
      ]),
    );

    out.push(`\n#### X2. Abusive accounts' share of confirmed points: safeguards and emergency controls\n`);
    out.push(
      table(['Safeguards', ...ids], [
        ['Core rules only (one award per member and post, new posts, Clique, replay refusal)', ...col(sim.core, (s) => pct(s.abusiveShare))],
        ['Plus abuse-targeted integrity (near duplicates, fragments, rate limit, account checks, collusion review, holds, reversals)', ...col(main, (s) => pct(s.abusiveShare))],
        ['Plus emergency ceilings (1,500 a member a week, 300 a member-creator pair a week)', ...col(sim.ceilings, (s) => pct(s.abusiveShare))],
        ['Total confirmed points with emergency ceilings, as a share of normal', ...sim.ceilings.map((x, i) => pct(x.s.total / Math.max(1, main[i].s.total)))],
        ['Genuine members touched by an emergency ceiling', ...col(sim.ceilings, (s) => `${s.genuineEmergency} of ${s.genuineCount}`)],
        ['Genuine median per 30 days with emergency ceilings', ...col(sim.ceilings, (s) => f0(s.genuineMedian30))],
        ['High activity median per 30 days with emergency ceilings', ...col(sim.ceilings, (s) => f0(s.highMedian30))],
      ]),
    );
    out.push(`\nEB2 under other emergency controls:\n`);
    out.push(
      table(['EB2 emergency control', 'Total confirmed points', 'Share of normal', 'Abusive share', 'Genuine median per 30 days', 'Genuine members touched'], [
        ['Normal operation', f0(main[2].s.total), '100.0%', pct(main[2].s.abusiveShare), f0(main[2].s.genuineMedian30), '0'],
        ...sim.eb2Emergency.map((x) => [x.label, f0(x.s.total), pct(x.s.total / main[2].s.total), pct(x.s.abusiveShare), f0(x.s.genuineMedian30), String(x.s.genuineEmergency)]),
      ]),
    );

    out.push(`\n#### X3. Creator publishing frequency: points a week from one Clique slot (a fan who views every new post, weeks 9 to 12)\n`);
    const sl = sim.slots;
    out.push(
      table(['Creator publishes', ...ids], [
        ['Once a week', ...sl.map((x) => f1(x.v.weekly.perWeek))],
        ['Three times a week', ...sl.map((x) => f1(x.v.three.perWeek))],
        ['Daily', ...sl.map((x) => f1(x.v.daily.perWeek))],
        ['Five a day', ...sl.map((x) => f1(x.v.several.perWeek))],
        ['Twelve a day (none detected as near duplicates)', ...sl.map((x) => f1(x.v.twelve.perWeek))],
        ['Ratio, five a day to once a week', ...sl.map((x) => ratio(x.v.several.perWeek, x.v.weekly.perWeek))],
        ['Of which bonus, once a week creator', ...sl.map((x) => f1(x.v.weekly.bonusPerWeek))],
        ['Of which bonus, five a day creator', ...sl.map((x) => f1(x.v.several.bonusPerWeek))],
        ['Status reached by a fan who views every post', ...sl.map((x) => x.v.weekly.status)],
      ]),
    );
    out.push(`\nBoost status by creator frequency, genuine members' open relationships on the last day (a fair route to loyalty benefits):\n`);
    out.push(
      table(['Share at Boost or above', ...ids], [
        ['Weekly and three-a-week creators', ...col(main, (s) => pct(s.flow.reachLow))],
        ['Daily creators', ...col(main, (s) => pct(s.flow.reachDaily))],
        ['Five-a-day creators', ...col(main, (s) => pct(s.flow.reachSeveral))],
      ]),
    );
    const lowRel = (world) => {
      let n = 0;
      for (const m of world.members) if (m.pointsSensitive || m.kind === 'ordinary' || m.kind === 'lowfreq') for (const id of m.clique) if (['weekly', 'three'].includes(world.byId.get(id)?.type)) n++;
      return n;
    };
    const totalLow = lowRel(w);
    out.push(`\nPoints-only creator choice: points-sensitive members (30% of ordinary members and all low-frequency followers, ${w.members.filter((m) => m.pointsSensitive).length} accounts) replace a low-frequency creator they chose with a five-a-day creator when 8 weeks of extra points exceed their personal threshold (an upper bound: every such swap is assumed to be for points alone):\n`);
    out.push(
      table(['Measure', ...ids], [
        ['Members who would swap at least one creator', ...sim.swaps.map((x) => f0(x.plan.size))],
        ['Low-frequency relationships replaced', ...sim.swaps.map((x) => f0([...x.plan.values()].reduce((s, p) => s + p.length, 0)))],
        ['As a share of all genuine low-frequency relationships', ...sim.swaps.map((x) => pct([...x.plan.values()].reduce((s, p) => s + p.length, 0) / Math.max(1, totalLow)))],
        ['Swappers\' points over the run, change', ...sim.swaps.map((x) => {
          const ids2 = [...x.plan.keys()];
          const b = ids2.reduce((s, id) => s + (x.before.s.per30ByMember.get(id) || 0), 0);
          const a = ids2.reduce((s, id) => s + (x.after.s.per30ByMember.get(id) || 0), 0);
          return ids2.length ? pct((a - b) / Math.max(1, b)) : 'n/a';
        })],
        ['Weekly Active Creator-Consumer Connections, change', ...sim.swaps.map((x) => pct(x.after.s.flow.waccc / Math.max(1, x.before.s.flow.waccc) - 1))],
      ]),
    );

    out.push(`\n#### X4. Creator and fan behavioural response (sensitivity analysis, not a forecast)\n`);
    out.push(
      'Responses: R0 none; R1 moderate (ordinary creators post 20% more, a fifth of the extra posts are near duplicates made for points, fans visit 5% more, attention per post falls with volume); R2 strong (40% more, 30% manufactured, visits up 10%). ED is held at R0: its limits give fans nothing for a creator\'s extra posts.\n',
    );
    const fw = sim.flywheel;
    out.push(
      table(['Measure', ...fw.map((x) => x.label)], [
        ['Authentic posts per 30 days (ordinary creators)', ...fw.map((x) => f0(x.s.flow.authenticPosts30))],
        ['Posts made only for points per 30 days', ...fw.map((x) => f0(x.s.flow.manufacturedPosts30))],
        ['Share of those caught as near duplicates (earn nothing)', ...fw.map((x) => (x.s.flow.manufacturedPosts30 ? pct(x.s.flow.manufacturedCaught) : 'n/a'))],
        ['Qualified views by authentic members per 30 days', ...fw.map((x) => f0(x.s.flow.qualified30))],
        ['Weekly Active Creator-Consumer Connections', ...fw.map((x) => f0(x.s.flow.waccc))],
        ['Active authentic members (last 28 days)', ...fw.map((x) => f0(x.s.flow.activeAuthentic))],
        ['Points to authentic members per 30 days', ...fw.map((x) => f0(x.s.flow.authenticPoints30))],
        ['Points per qualified view', ...fw.map((x) => f2(x.s.flow.pointsPerQualified))],
        ['Points per active connection per week', ...fw.map((x) => f1(x.s.flow.pointsPerConnectionWeek))],
        ['Abusive share of confirmed points', ...fw.map((x) => pct(x.s.abusiveShare))],
      ]),
    );

    // Economics at 10,000 members (the simulation scaled by 10).
    const scale = 10000 / w.members.length;
    const edR0 = fw[0];
    const cases = [
      ['ED, R0', edR0, null],
      ['EB2, R0', fw[1], null],
      ['EB2, R1', fw.find((x) => x.label === 'EB2, moderate response'), null],
      ['EB2, R2', fw[fw.length - 1], null],
      ['EB2, R1, revenue flat', fw.find((x) => x.label === 'EB2, moderate response'), edR0],
    ];
    out.push(`\n#### X5. Rewards and revenue together, moderate monetization, 10,000 members (a month, hypothetical Canadian dollars)\n`);
    const mm = MONETIZATION.moderate;
    const econ = cases.map(([label, x, flat]) => ({ label, x, e: monetize(x.s.flow, mm, { scale, revenueFrom: flat ? flat.s.flow : null, abusiveShare: x.s.abusiveShare }) }));
    out.push(
      table(['Step', ...econ.map((c) => c.label)], [
        ['Qualified views (authentic)', ...econ.map((c) => f0(c.x.s.flow.qualified30 * scale))],
        ['Organic impressions that can carry ads', ...econ.map((c) => f0(c.e.organic))],
        ['Ad slots at 1 in 12 (fixed, never raised to fund points)', ...econ.map((c) => f0(c.e.slots))],
        ['Filled impressions (fill 50%)', ...econ.map((c) => f0(c.e.filled))],
        ['Gross revenue (eCPM $4)', ...econ.map((c) => usd(c.e.gross))],
        ['Net after serving and partner costs', ...econ.map((c) => usd(c.e.net))],
        ['Eligible net content-associated revenue', ...econ.map((c) => usd(c.e.eligible))],
        ['Creators 40%', ...econ.map((c) => usd(c.e.creators))],
        ['Fan pool 20%', ...econ.map((c) => usd(c.e.fanPool))],
        ['Splitpost 40% plus general feed revenue', ...econ.map((c) => usd(c.e.splitpost))],
        ['Operating costs (variable and fixed)', ...econ.map((c) => usd(c.e.opCost))],
        ['Platform contribution margin before rewards', ...econ.map((c) => usd(c.e.margin))],
        ['Points issued (all accounts)', ...econ.map((c) => f0(c.e.points))],
        ['Eligible net revenue per 1,000 points', ...econ.map((c) => usd2(c.e.eligiblePer1000Points))],
        ['Fan pool per 1,000 points (floating value of 1,000 points)', ...econ.map((c) => usd2(c.e.fanPoolPer1000Points))],
        ['Creator earnings per active audience relationship', ...econ.map((c) => usd2(c.e.creatorPerRelationship))],
        ['Fan pool lost to abusive points (dilution)', ...econ.map((c) => usd(c.e.dilution))],
        ...POINT_VALUES.map((v, i) => [`Shortfall if points were worth $${v} (100% redeemed)`, ...econ.map((c) => usd(c.e.byValue[i].shortfall))]),
        ...POINT_VALUES.map((v, i) => [`Margin after covering that shortfall, $${v}`, ...econ.map((c) => usd(c.e.byValue[i].marginAfter))]),
      ]),
    );
    out.push(`\n#### X6. Efficiency across monetization scenarios, 10,000 members (EB2 with moderate response, against ED with none)\n`);
    const r1 = cases[2][1];
    const scen = ['zero', 'conservative', 'moderate', 'optimistic'];
    const rows = scen.map((k) => {
      const m = MONETIZATION[k];
      const base = monetize(edR0.s.flow, m, { scale });
      const alt = monetize(r1.s.flow, m, { scale, abusiveShare: r1.s.abusiveShare });
      const flat = monetize(r1.s.flow, m, { scale, revenueFrom: edR0.s.flow });
      const inc = incremental(base, alt, 0.001);
      const incFlat = incremental(base, flat, 0.001);
      return [m.name, usd(alt.eligible), usd(alt.fanPool), usd2(alt.eligiblePer1000Points), usd2(alt.fanPoolPer1000Points), usd2(alt.creatorPerRelationship), usd(alt.margin), usd(alt.byValue[1].shortfall), inc.ratio == null ? 'n/a' : f3(inc.ratio), incFlat.ratio == null ? 'n/a' : f3(incFlat.ratio)];
    });
    out.push(
      table(['Scenario', 'Eligible net revenue', 'Fan pool', 'Eligible revenue per 1,000 points', 'Fan pool per 1,000 points', 'Creator earnings per relationship', 'Margin before rewards', 'Shortfall at $0.001 a point', 'Incremental revenue per $1 of incremental reward funding at $0.001', 'Same, participation up and revenue flat'], rows),
    );
    // Revenue needed to fund points at a value.
    out.push(`\nBreak-even: the eCPM at which the 20% fan pool alone would fund every point at a value (moderate fill and spacing, EB2 with moderate response):\n`);
    const be = (x, v) => {
      const m = MONETIZATION.moderate;
      const unit = monetize(x.s.flow, { ...m, ecpm: 1 }, { scale });
      return (unit.points * v) / Math.max(1e-9, unit.fanPool);
    };
    out.push(
      table(['Point value', 'ED, R0', 'EB2, R0', 'EB2, R1', 'EB2, R2', 'EA, R1'], POINT_VALUES.map((v) => [`$${v}`, ...[edR0, fw[1], r1, fw[fw.length - 1], fw.find((x) => x.label === 'EA, moderate response')].map((x) => usd2(be(x, v)))])),
    );

    out.push(`\n#### X7. Platform size and participation (a month; resampled from the simulation)\n`);
    const sizes = [100, 1000, 10000, 100000];
    const sizeRows = [];
    for (const x of main) {
      const samp = samplesFrom(x.s, w);
      for (const N of sizes) {
        const d = scaleDistribution(samp, N, { participation: 0.5, abusivePrevalence: 0.04 });
        sizeRows.push([x.cfg.id, f0(N), f0(d.active), f0(d.total), f0(d.perActive), f0(d.perCreator), pct(d.top1), pct(d.top10), pct(d.abusiveShare)]);
      }
    }
    out.push(table(['Alternative', 'Members', 'Active (50%)', 'Points a month', 'Per active member', 'Per creator', 'Top 1%', 'Top 10%', 'Abusive share (4% of active accounts are uncaught abusive accounts)'], sizeRows));
    out.push(`\nParticipation assumptions at 10,000 members:\n`);
    const parts = [
      ['Low: 30% active, 2% abusive', 0.3, 0.02],
      ['Central: 50% active, 4% abusive', 0.5, 0.04],
      ['High: 70% active, 4% abusive', 0.7, 0.04],
      ['Stress: 70% active, 10% abusive', 0.7, 0.1],
    ];
    out.push(
      table(['Assumption', ...ids.map((i) => `${i} points a month`), ...ids.map((i) => `${i} abusive share`)], parts.map(([label, p, a]) => [
        label,
        ...main.map((x) => f0(scaleDistribution(samplesFrom(x.s, w), 10000, { participation: p, abusivePrevalence: a }).total)),
        ...main.map((x) => pct(scaleDistribution(samplesFrom(x.s, w), 10000, { participation: p, abusivePrevalence: a }).abusiveShare)),
      ])),
    );
    out.push(`\nHypothetical redemption cost a month at 10,000 members (central participation) and the 20% fan pool under each revenue scenario (no partner funding):\n`);
    const redRows = [];
    for (const x of main) {
      const d = scaleDistribution(samplesFrom(x.s, w), 10000, { participation: 0.5, abusivePrevalence: 0.04 });
      const pools = scen.map((k) => monetize(x.s.flow, MONETIZATION[k], { scale: (10000 * 0.5) / Math.max(1, x.s.flow.activeAuthentic) }).fanPool);
      redRows.push([x.cfg.id, f0(d.total), ...POINT_VALUES.map((v) => usd(d.total * v)), ...pools.map(usd), usd(Math.max(0, d.total * 0.001 - pools[2]))]);
    }
    out.push(table(['Alternative', 'Points a month', ...POINT_VALUES.map((v) => `Cost at $${v}`), ...scen.map((k) => `Fan pool, ${MONETIZATION[k].name}`), 'Shortfall at $0.001, moderate'], redRows));

    out.push(`\n#### X8. Progression: introductory benefit against four credited weeks (EB2)\n`);
    out.push(
      table(['Progression', 'First benefit for a fully consistent fan', 'Genuine relationships at Boost or above, day 28', 'Same, day 84', 'Genuine median per 30 days', 'Total confirmed points, share of four-weeks-only'], sim.progression.map((x) => {
        const first = x.p.levels[1].credits + 1; // credited weeks are judged one week later
        return [
          x.p.name,
          `end of week ${first}`,
          pct(x.early.x.reachAll),
          pct(x.full.x.reachAll),
          f0(x.full.s.genuineMedian30),
          pct(x.full.s.total / sim.progression[0].full.s.total),
        ];
      })),
    );
    const eb2 = main[2].s;
    out.push(`\nThe 2,500 qualification threshold and the six levels (0, 100, 500, 2,500, 10,000, 25,000) at simulated rates (months to reach, from zero):\n`);
    const months = (per30, t) => (per30 > 0 ? f1(t / per30) : 'never');
    out.push(
      table(['Member', ...ids.map((i) => `${i} months to 2,500`), 'EB2 months to 10,000', 'EB2 months to 25,000'], [
        ['Genuine median', ...main.map((x) => months(x.s.genuineMedian30, 2500)), months(eb2.genuineMedian30, 10000), months(eb2.genuineMedian30, 25000)],
        ['Quiet', ...main.map((x) => months(x.s.kindMedian30.quiet, 2500)), months(eb2.kindMedian30.quiet, 10000), months(eb2.kindMedian30.quiet, 25000)],
        ['Low-frequency follower', ...main.map((x) => months(x.s.kindMedian30.lowfreq, 2500)), months(eb2.kindMedian30.lowfreq, 10000), months(eb2.kindMedian30.lowfreq, 25000)],
        ['High-frequency follower', ...main.map((x) => months(x.s.kindMedian30.highfreq, 2500)), months(eb2.kindMedian30.highfreq, 10000), months(eb2.kindMedian30.highfreq, 25000)],
        ['High activity', ...main.map((x) => months(x.s.highMedian30, 2500)), months(eb2.highMedian30, 10000), months(eb2.highMedian30, 25000)],
      ]),
    );

    out.push(`\n#### X9. Grace for member absence and creator silence (EB2)\n`);
    out.push(
      table(['Grace rule', 'Returning members: median per 30 days', 'Returning members: relationships at Boost Plus', 'All genuine: at Boost or above', 'Genuine median per 30 days'], sim.grace.map((x) => [
        x.label,
        f0(x.s.kindMedian30.returning),
        pct(x.x.reachReturningPlus),
        pct(x.x.reachAll),
        f0(x.s.genuineMedian30),
      ])),
    );
    out.push(`\n#### X10. Replacement cooldown (next available Clique slot), EB2\n`);
    out.push(
      table(['Cooldown days', ...sim.cooldown.map((x) => String(x.c))], [
        ['Slot cycler: median per 30 days', ...sim.cooldown.map((x) => f0(x.s.kindMedian30.cycler))],
        ['Slot cycler: additions refused (waiting for a slot)', ...sim.cooldown.map((x) => f0(x.x.addsRefused))],
        ['Slot cycler: Clique size on the last day, median', ...sim.cooldown.map((x) => f0(x.x.cyclerClique))],
        ['Genuine median per 30 days', ...sim.cooldown.map((x) => f0(x.s.genuineMedian30))],
        ['Abusive share', ...sim.cooldown.map((x) => pct(x.s.abusiveShare))],
      ]),
    );
  }
  out.push(`\n#### X11. The twelve acceptance scenarios (${SCENARIO_DAYS} days; per account where several are observed)\n`);
  for (const { sc, by } of sim.scenarios) {
    out.push(`\n**Scenario ${sc.n}. ${sc.title}.** Member-facing explanation: "${sc.explain}"\n`);
    out.push(
      table(['Alternative', 'Base', 'Bonus', 'Total confirmed', 'Pending review', 'Before review (gross)', 'Per week', 'Boost status at the end (relationships)', 'Integrity intervention'], by.map(({ cfg, r }) => [
        cfg.id,
        f0(r.base),
        f0(r.bonus),
        f0(r.total),
        f0(r.held),
        f0(r.gross),
        f1(r.perWeek),
        Object.entries(r.statuses).map(([k, v]) => `${k} ${v}`).join(', ') || 'none open',
        interventionText(r),
      ])),
    );
  }
  return out.join('\n');
}

function interventionText(r) {
  const parts = [];
  const rj = r.rejections;
  const add = (k, label) => rj[k] && parts.push(`${label} ${f0(rj[k])}`);
  add('replayed_event', 'repeats refused');
  add('already_counted', 'already counted');
  add('not_new_content', 'not new content');
  add('rate_limited', 'rate limited');
  add('pair_weekly_cap', 'creator weekly limit');
  add('member_weekly_cap', 'member weekly limit');
  add('account_suspended', 'after suspension');
  if (r.notes.bonus_limit_reached) parts.push(`bonus limit reached ${f0(r.notes.bonus_limit_reached)} (base still paid)`);
  if (r.notes.bonus_rate_zero || r.notes.bonus_rate_reduced) parts.push(`reduced bonus rate ${f0((r.notes.bonus_rate_zero || 0) + (r.notes.bonus_rate_reduced || 0))}`);
  if (r.interventions.some((x) => x.startsWith('reversed'))) parts.push(`held, reviewed, reversed (${pct(r.suspended)} suspended)`);
  else if (r.interventions.some((x) => x.startsWith('held'))) parts.push('held for review');
  if (r.interventions.includes('signal:slot_cycling')) parts.push('slot cycling review signal');
  return parts.join('; ') || 'none';
}

const authenticKinds = new Set(['ordinary', 'quiet', 'high', 'lowfreq', 'highfreq', 'returning', 'replayer']);
function reachAll(r) {
  let a = 0;
  let n = 0;
  const kinds = new Map(r.world.members.map((m) => [m.id, m.kind]));
  for (const st of r.engine.stints) {
    if (st.removedDay !== null || !authenticKinds.has(kinds.get(st.fan))) continue;
    n++;
    if (st.tier >= 1) a++;
  }
  return a / Math.max(1, n);
}
function reachKind(r, kind, tier) {
  let a = 0;
  let n = 0;
  const kinds = new Map(r.world.members.map((m) => [m.id, m.kind]));
  for (const st of r.engine.stints) {
    if (st.removedDay !== null || kinds.get(st.fan) !== kind) continue;
    n++;
    if (st.tier >= tier) a++;
  }
  return a / Math.max(1, n);
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? Number(process.argv[i + 1]) : dflt;
  };
  console.log(reportExt({ seed: arg('seed', 20261203), members: arg('members', 1000), days: arg('days', 84) }));
}
