#!/usr/bin/env node
// Growth sensitivity for the revised loyalty alternatives (supplementary
// clarification: creator acquisition and activation, fan activation, repeat
// visits, audience retention, Weekly Active Creator-Consumer Connections).
//   node scripts/loyalty-sim/ext-growth.mjs [--seed 20261203] [--members 1000]
//
// EVERY UPLIFT HERE IS AN ASSUMPTION TO BE VALIDATED WITH TESTERS AND THE
// PILOT, not a finding of the simulation. The agent simulation holds Cliques,
// churn and sign-ups fixed, so it cannot measure these effects. This model
// asks a narrower question: if predictable earning produced uplifts in these
// ranges, how would the recommendation and the revenue chain change?
//
// Monthly cohort model over 6 months from a platform of 10,000 members.
// ED (Configuration C) is the reference: zero uplift by definition. Each
// alternative's uplift = range value x its predictability weight.

import { ALTERNATIVES } from './ext-configs.mjs';
import { buildExtWorld, runExt } from './ext-world.mjs';
import { summarizeExt } from './ext-metrics.mjs';
import { MONETIZATION, monetize } from './ext-economics.mjs';

// Predictability and comprehension weight (assumption, from R4): how much of
// a range an alternative would realise. ED is the reference (0).
export const WEIGHTS = { EA: 1, EB1: 0.9, EB2: 1, EC: 0.6, ED: 0 };

// Uplift ranges at weight 1, relative to ED (assumptions, labelled).
export const RANGES = {
  none: { name: 'None (uplift not realised)', retention: 0, fanActivation: 0, repeatVisits: 0, creatorAcquisition: 0, creatorActivation: 0 },
  low: { name: 'Low', retention: 0.05, fanActivation: 0.02, repeatVisits: 0.02, creatorAcquisition: 0.02, creatorActivation: 0.02 },
  central: { name: 'Central', retention: 0.1, fanActivation: 0.05, repeatVisits: 0.05, creatorAcquisition: 0.05, creatorActivation: 0.05 },
  high: { name: 'High', retention: 0.2, fanActivation: 0.1, repeatVisits: 0.1, creatorAcquisition: 0.1, creatorActivation: 0.1 },
};

// Reference platform dynamics (assumptions): ED with no uplift.
export const BASELINE = {
  members: 10000,
  creators: 1250,
  memberSignupsPerMonth: 0.08, // new members a month, share of starting members
  activeShare: 0.5, // of members, month 0
  newMemberActivation: 0.45, // share of new members who become active
  activeChurn: 0.1, // share of active members who become inactive each month
  creatorSignupsPerMonth: 0.05,
  creatorActivation: 0.6, // share of creators publishing in a month
  months: 6,
};

// flow: summarizeExt(...).flow of the alternative at the simulated size,
// used for per active member rates (qualified views, connections, points).
export function project(flow, weight, range, base = BASELINE) {
  const u = (k) => weight * range[k];
  const churn = base.activeChurn * (1 - u('retention'));
  const activation = Math.min(1, base.newMemberActivation * (1 + u('fanActivation')));
  const creatorAct = Math.min(1, base.creatorActivation * (1 + u('creatorActivation')));
  let members = base.members;
  let active = base.members * base.activeShare;
  let creators = base.creators;
  for (let m = 0; m < base.months; m++) {
    const signups = base.members * base.memberSignupsPerMonth;
    members += signups;
    active = active * (1 - churn) + signups * activation;
    creators += base.creators * base.creatorSignupsPerMonth * (1 + u('creatorAcquisition'));
  }
  const activeCreators = creators * creatorAct;
  // Per active member rates from the simulation, scaled by repeat visits and
  // by authentic supply per member (active creators per active member,
  // relative to month 0), with attention falling as supply grows (exponent 0.6).
  const perActive = flow.activeAuthentic > 0 ? 1 / flow.activeAuthentic : 0;
  const supply0 = (base.creators * base.creatorActivation) / (base.members * base.activeShare);
  const supply = activeCreators / active;
  const consumption = (1 + u('repeatVisits')) * Math.pow(supply / supply0, 0.6);
  const qualified30 = flow.qualified30 * perActive * active * consumption;
  const waccc = flow.waccc * perActive * active * (1 + u('repeatVisits') / 2);
  const pointsPerQualified = flow.totalPoints30 / Math.max(1, flow.qualified30);
  const totalPoints30 = qualified30 * pointsPerQualified;
  return {
    members,
    active,
    activeCreators,
    qualified30,
    waccc,
    totalPoints30,
    flow: { qualified30, waccc, activeAuthentic: active, totalPoints30, authenticPoints30: totalPoints30 },
  };
}

export function growthTable(mainRuns, monetization = MONETIZATION.moderate, v = 0.001) {
  const ed = mainRuns.find((x) => x.id === 'ED');
  const edP = project(ed.flow, 0, RANGES.none);
  const edM = monetize(edP.flow, monetization);
  const rows = [];
  for (const [rk, range] of Object.entries(RANGES)) {
    for (const x of mainRuns) {
      const p = project(x.flow, WEIGHTS[x.id], range);
      const m = monetize(p.flow, monetization);
      const dRev = m.eligible + m.general - (edM.eligible + edM.general);
      const dFund = (p.totalPoints30 - edP.totalPoints30) * v;
      rows.push({ range: rk, id: x.id, p, m, dRev, dFund, ratio: dFund > 0 ? dRev / dFund : null });
    }
  }
  return { rows, edP, edM };
}

const f0 = (n) => Math.round(n).toLocaleString('en-US');
const pct = (n) => `${(Math.round(n * 1000) / 10).toFixed(1)}%`;
const usd = (n) => `$${n < 0 ? '-' : ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const usd4 = (n) => `$${n.toFixed(4)}`;

export function growthReport({ seed = 20261203, members = 1000, days = 84 } = {}) {
  const world = buildExtWorld({ seed, members });
  const mainRuns = ALTERNATIVES.map((cfg) => ({ id: cfg.id, flow: summarizeExt(runExt(world, cfg, days)).flow }));
  const out = [];
  out.push('#### X12. Growth sensitivity: assumed uplifts from predictable earning (month 6, 10,000 starting members, moderate monetization)\n');
  out.push('Assumptions, not findings. Reference dynamics (ED, no uplift): 8% new members a month, 45% of them become active, 10% of active members lapse each month, 5% new creators a month, 60% of creators publish in a month. Uplifts at weight 1 (relative to ED): retention (lower lapse) 5%, 10%, 20%; fan activation, repeat visits, creator acquisition and creator activation 2%, 5%, 10% each (low, central, high). Weights for how much of a range each alternative realises, from predictability and comprehension (R4): EA 1, EB1 0.9, EB2 1, EC 0.6, ED 0. Eligible revenue includes general feed revenue in the incremental column; points are valued at a hypothetical $0.001 only to compare scale.\n');
  const { rows, edP, edM } = growthTable(mainRuns);
  const head = ['Uplift range', 'Alternative', 'Active members', 'Change against ED', 'Active creators', 'Weekly Active Creator-Consumer Connections', 'Qualified views a month', 'Points a month', 'Eligible net revenue', 'Fan pool', 'Fan pool per 1,000 points', 'Incremental revenue per $1 of incremental reward funding'];
  const line = (c) => `| ${c.join(' | ')} |`;
  out.push(line(head));
  out.push(line(head.map(() => '---')));
  for (const r of rows) {
    out.push(line([
      RANGES[r.range].name,
      r.id,
      f0(r.p.active),
      pct(r.p.active / edP.active - 1),
      f0(r.p.activeCreators),
      f0(r.p.waccc),
      f0(r.p.qualified30),
      f0(r.p.totalPoints30),
      usd(r.m.eligible),
      usd(r.m.fanPool),
      usd4(r.m.fanPoolPer1000Points),
      r.ratio == null ? 'n/a' : r.ratio.toFixed(3),
    ]));
  }
  out.push(`\nReference ED at month 6: ${f0(edP.active)} active members, eligible net revenue ${usd(edM.eligible)}, fan pool ${usd(edM.fanPool)} a month.`);
  return out.join('\n');
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? Number(process.argv[i + 1]) : dflt;
  };
  console.log(growthReport({ seed: arg('seed', 20261203), members: arg('members', 1000) }));
}
