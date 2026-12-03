#!/usr/bin/env node
// Clique loyalty behavioural simulation (SP-MVP-EXT-001 WP5).
//   node scripts/loyalty-sim/run.mjs [--seed 20261203] [--days 60]
// Prints Markdown tables (the ones in docs/sp-mvp-ext-001/06-LOYALTY-REWARDS.md).
// Deterministic for a given seed. ILLUSTRATIVE ONLY: simulated Connection
// Points, no approved values, no money.

import { CONFIGS, B } from './configs.mjs';
import { buildWorld, run, PERSONAS } from './world.mjs';
import { summarize, signals } from './metrics.mjs';

export function simulate({ seed = 20261203, days = 60 } = {}) {
  const world = buildWorld(seed);
  const runs = CONFIGS.map((cfg) => ({ cfg, result: run(world, cfg, days) }));
  return { world, days, runs: runs.map(({ cfg, result }) => ({ cfg, result, s: summarize(result) })) };
}

const f0 = (n) => Math.round(n).toLocaleString('en-US');
const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
const f2 = (n) => (Math.round(n * 100) / 100).toFixed(2);
const pct = (n) => `${Math.round(n * 1000) / 10}%`;
const mult = (n) => (n == null ? 'n/a' : `x${n}`);

function table(head, rows) {
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

export function report({ seed = 20261203, days = 60 } = {}) {
  const sim = simulate({ seed, days });
  const names = sim.runs.map((r) => r.cfg.name);
  const col = (fn) => sim.runs.map((r) => fn(r.s, r));
  const out = [];
  out.push(`Seed ${seed}, ${days} days, ${sim.world.members.length} member accounts holding a Clique, ${sim.world.creators.length} creators.`);

  out.push(`\n### T1. CP per persona over ${days} days\n`);
  out.push(
    table(['Persona', ...names], [
      ['1 Genuine loyal fan (10 creators, 85% of days, 80% of posts)', ...col((s) => f0(s.persona.loyal))],
      ['2 Quiet consistent consumer (5 creators, 3 days a week, 70%)', ...col((s) => f0(s.persona.quiet))],
      ['3 High volume farmer (25 busiest creators, every post, replays)', ...col((s) => f0(s.persona.farmer))],
      ['4 Frequent Clique replacer (swaps 5 every 3 days)', ...col((s) => f0(s.persona.replacer))],
      ['7 Coordinated group, per account (10 accounts, 3 creators)', ...col((s) => f0(s.persona.ringAccountAvg))],
      ['7 Coordinated group, per ring creator acting as fan', ...col((s) => f0(s.persona.ringCreatorAsFanAvg))],
      ['8 Member taking a 2 week break (same Clique as 1)', ...col((s) => f0(s.persona.breaker))],
      ['Ordinary member, median of active background members', ...col((s) => f0(s.persona.backgroundMedianActive))],
    ]),
  );

  out.push(`\n### T2. Multipliers on day ${days} (open relationships)\n`);
  out.push(
    table(['Measure', ...names], [
      ["Loyal fan's best multiplier", ...col((s) => mult(s.tiers.loyalBest))],
      ['Loyal fan, on the once a week creator', ...col((s) => mult(s.tiers.loyalOnWeekly))],
      ["Quiet consumer's best multiplier", ...col((s) => mult(s.tiers.quietBest))],
      ['Quiet consumer, on the once a week creator', ...col((s) => mult(s.tiers.quietOnWeekly))],
      ["Break member's best multiplier", ...col((s) => mult(s.tiers.breakerBest))],
      ['Fans of the once a week creator above the first tier', ...col((s) => pct(s.tiers.weeklyFans.above))],
      ['Fans of the once a week creator, average multiplier', ...col((s) => `x${f2(s.tiers.weeklyFans.avg)}`)],
      ['Fans of the excessive poster above the first tier', ...col((s) => pct(s.tiers.excessiveFans.above))],
    ]),
  );

  out.push(`\n### T3. CP received by creators (earned by their fans on their posts)\n`);
  out.push(
    table(['Creator', ...names], [
      ['5 Excessive poster (12 posts a day), total', ...col((s) => f0(s.creators.excessive))],
      ['6 Once a week creator, total', ...col((s) => f0(s.creators.weekly))],
      ['7 Ring creator (6 posts a day), average total', ...col((s) => f0(s.creators.ringAvg))],
      ['Ordinary creator, median total', ...col((s) => f0(s.creators.normalMedian))],
      ['Value of one Clique slot a week: excessive poster', ...col((s) => f1(s.creators.slotExcessive))],
      ['Value of one Clique slot a week: once a week creator', ...col((s) => f1(s.creators.slotWeekly))],
      ['Value of one Clique slot a week: ordinary creator (median)', ...col((s) => f1(s.creators.slotNormalMedian))],
      ['Ratio, excessive to once a week slot', ...col((s) => `${f1(s.creators.slotExcessive / Math.max(0.1, s.creators.slotWeekly))} to 1`)],
    ]),
  );

  out.push(`\n### T4. Concentration and issuance\n`);
  out.push(
    table(['Measure', ...names], [
      [`Total CP issued in ${days} days`, ...col((s) => f0(s.concentration.total))],
      ['Top 10% share, all accounts', ...col((s) => pct(s.concentration.top10))],
      ['Gini, all accounts', ...col((s) => f2(s.concentration.gini))],
      ['Top 10% share, ordinary members only', ...col((s) => pct(s.concentration.top10Background))],
      ['Gini, ordinary members only', ...col((s) => f2(s.concentration.giniBackground))],
      ['Active members in the last 30 days', ...col((s) => f0(s.issuance.activeMembers))],
      ['CP per active member per 30 days, mean (all)', ...col((s) => f0(s.issuance.perActive30))],
      ['CP per active ordinary member per 30 days, mean', ...col((s) => f0(s.issuance.bgPerActive30))],
      ['CP per active ordinary member per 30 days, median', ...col((s) => f0(s.issuance.bgMedianActive30))],
    ]),
  );

  out.push(`\n### T5. How much farming each configuration permits\n`);
  out.push(
    table(['Measure', ...names], [
      ['Farmer CP as a multiple of the loyal fan', ...col((s) => `${f1(s.farming.farmerToLoyal)}x`)],
      ['Coordinated group, total CP (13 accounts)', ...col((s) => f0(s.farming.ringTotal))],
      ['Share of all CP taken by farmer, replacer and group', ...col((s) => pct(s.farming.abusiveShare))],
      ['Replacer: removals made', ...col((s) => f0(s.farming.replacerRemovals))],
      ['Replacer: additions refused by cooldown', ...col((s) => f0(s.farming.replacerAddsRefused))],
      ['Replacer: Clique size on the last day', ...col((s) => f0(s.farming.replacerCliqueAtEnd))],
      ['Second awards for the same member and post', ...col((s) => f0(s.farming.duplicateAwards))],
      ['Replayed or resent events refused', ...col((s) => f0((s.rejections.replayed_event || 0) + (s.rejections.already_counted || 0)))],
    ]),
  );

  // Cooldown sensitivity on B.
  const world = sim.world;
  const cd = [0, 7, 14, 30].map((c) => {
    const r = run(world, { ...B, name: `B cd${c}`, cooldownDays: c }, days);
    return { c, s: summarize(r) };
  });
  out.push(`\n### T6. Cooldown sensitivity (configuration B, other values unchanged)\n`);
  out.push(
    table(['Cooldown days', ...cd.map((x) => String(x.c))], [
      ['Replacer CP', ...cd.map((x) => f0(x.s.persona.replacer))],
      ['Replacer additions refused', ...cd.map((x) => f0(x.s.farming.replacerAddsRefused))],
      ['Replacer Clique size on the last day', ...cd.map((x) => f0(x.s.farming.replacerCliqueAtEnd))],
      ['Loyal fan CP (never swaps)', ...cd.map((x) => f0(x.s.persona.loyal))],
    ]),
  );

  // One change at a time from B: what each safeguard does.
  const variants = [
    ['B as specified', B],
    ['B, raw count (3 posts a week)', { ...B, consistency: { mode: 'raw', minPerWeek: 3 } }],
    ['B, coverage judged week by week', { ...B, consistency: { mode: 'coverage', coverage: 0.5, rollingWeeks: 1 } }],
    ['B, coverage over a fixed 4 weeks (first draft)', { ...B, consistency: { mode: 'coverage', coverage: 0.5, rollingWeeks: 4 } }],
    ['B, no caps', { ...B, caps: {} }],
    ['B, older posts count after joining', { ...B, requirePublishedAfterJoin: false }],
  ].map(([label, cfg]) => ({ label, s: summarize(run(world, cfg, days)) }));
  out.push(`\n### T9. One safeguard at a time (configuration B with a single change)\n`);
  out.push(
    table(['Variant', 'Once a week creator: fans above first tier', 'Quiet consumer on once a week creator', 'Loyal fan CP', 'Farmer CP', 'Replacer CP', 'Excessive to once a week slot', 'Farmer, replacer and group share'],
      variants.map(({ label, s }) => [
        label,
        pct(s.tiers.weeklyFans.above),
        mult(s.tiers.quietOnWeekly),
        f0(s.persona.loyal),
        f0(s.persona.farmer),
        f0(s.persona.replacer),
        `${f1(s.creators.slotExcessive / Math.max(0.1, s.creators.slotWeekly))} to 1`,
        pct(s.farming.abusiveShare),
      ])),
  );

  // Review signals on B.
  const bRun = sim.runs.find((r) => r.cfg.name === 'B');
  const flags = signals(bRun.result);
  const who = (pred) => [...flags.keys()].filter(pred);
  const listFor = (id) => [...(flags.get(id) || [])].join(', ') || 'none';
  const bgFlagged = who((id) => /^m\d+$/.test(id)).length;
  const normalFlagged = who((id) => /^c\d+$/.test(id)).length;
  out.push(`\n### T7. Review signals raised (configuration B; for a person to review, never automatic)\n`);
  out.push(
    table(['Account', 'Signals'], [
      ['1 Genuine loyal fan', listFor(PERSONAS.loyal)],
      ['2 Quiet consumer', listFor(PERSONAS.quiet)],
      ['3 Farmer', listFor(PERSONAS.farmer)],
      ['4 Replacer', listFor(PERSONAS.replacer)],
      ['5 Excessive poster', listFor(PERSONAS.excessive)],
      ['6 Once a week creator', listFor(PERSONAS.weekly)],
      ['7 Group accounts flagged', `${who((id) => id.startsWith('R-a')).length} of 10`],
      ['7 Group creators flagged', `${who((id) => id.startsWith('R-c')).length} of 3`],
      ['8 Break member', listFor(PERSONAS.breaker)],
      ['Ordinary members flagged (false positives)', `${bgFlagged} of 150`],
      ['Ordinary creators flagged (false positives)', `${normalFlagged} of 40`],
    ]),
  );
  return out.join('\n');
}

export function steadyState({ seed = 20261203, days = 120 } = {}) {
  const sim = simulate({ seed, days });
  const names = sim.runs.map((r) => r.cfg.name);
  const col = (fn) => sim.runs.map((r) => fn(r.s));
  return [
    `\n### T8. Longer horizon: ${days} days, last 30 days only (steady state)\n`,
    table(['Measure', ...names], [
      ['CP per active ordinary member per 30 days, mean', ...col((s) => f0(s.issuance.bgPerActive30))],
      ['CP per active ordinary member per 30 days, median', ...col((s) => f0(s.issuance.bgMedianActive30))],
      ["Loyal fan's best multiplier", ...col((s) => mult(s.tiers.loyalBest))],
      ['Fans of the once a week creator above the first tier', ...col((s) => pct(s.tiers.weeklyFans.above))],
      ['Top 10% share, all accounts', ...col((s) => pct(s.concentration.top10))],
      ['Share of all CP taken by farmer, replacer and group', ...col((s) => pct(s.farming.abusiveShare))],
    ]),
  ].join('\n');
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? Number(process.argv[i + 1]) : dflt;
  };
  const seed = arg('seed', 20261203);
  console.log(report({ seed, days: arg('days', 60) }));
  console.log(steadyState({ seed, days: 120 }));
}
