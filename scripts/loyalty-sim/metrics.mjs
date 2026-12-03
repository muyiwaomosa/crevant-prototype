// Measures computed from a simulation run. Pure functions of the run.

import { PERSONAS, RING_ACCOUNTS, RING_CREATORS } from './world.mjs';

export function gini(values) {
  const xs = values.filter((v) => v >= 0).sort((a, b) => a - b);
  const n = xs.length;
  const total = xs.reduce((s, v) => s + v, 0);
  if (n === 0 || total === 0) return 0;
  let weighted = 0;
  xs.forEach((v, i) => {
    weighted += (i + 1) * v;
  });
  return (2 * weighted) / (n * total) - (n + 1) / n;
}

export function topShare(values, fraction = 0.1) {
  const xs = [...values].sort((a, b) => b - a);
  const total = xs.reduce((s, v) => s + v, 0);
  if (total === 0) return 0;
  const k = Math.max(1, Math.ceil(xs.length * fraction));
  return xs.slice(0, k).reduce((s, v) => s + v, 0) / total;
}

export const median = (values) => {
  const xs = [...values].sort((a, b) => a - b);
  if (xs.length === 0) return 0;
  const m = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
};

export function cpBy(engine, key, from = 0, to = Infinity) {
  const out = new Map();
  for (const l of engine.ledger) {
    if (l.day < from || l.day > to) continue;
    out.set(l[key], (out.get(l[key]) || 0) + l.cp);
  }
  return out;
}

// Current multiplier of the open stint, or 1 when the creator is not in the Clique.
export function currentMultiplier(engine, fan, creator) {
  const s = engine.clique(fan).get(creator);
  return s ? engine.multiplier(s) : null;
}

export function summarize(result) {
  const { engine: e, log, days } = result;
  const world = result.world;
  const fanCp = cpBy(e, 'fan');
  const creatorCp = cpBy(e, 'creator');
  const fans = world.members.map((m) => m.id);
  const cp = (id) => fanCp.get(id) || 0;
  const bg = world.members.filter((m) => m.kind === 'background');

  // Issuance per active member over the last 30 days of the run.
  const from = days - 30;
  const lastCp = cpBy(e, 'fan', from, days - 1);
  const active = fans.filter((id) => (log.activeDays.get(id) || []).some((d) => d >= from));
  const activeCp = active.map((id) => lastCp.get(id) || 0);
  const bgActive = bg.filter((m) => active.includes(m.id)).map((m) => lastCp.get(m.id) || 0);

  // Value of one Clique slot per week, by creator: CP the creator's fans earned / slot-weeks held.
  const slotWeeks = new Map();
  for (const s of e.stints) {
    const end = s.removedDay ?? days;
    slotWeeks.set(s.creator, (slotWeeks.get(s.creator) || 0) + (end - s.addedDay) / 7);
  }
  const slotValue = (id) => (creatorCp.get(id) || 0) / (slotWeeks.get(id) || 1);
  const normalCreators = world.creators.filter((c) => c.kind === 'normal');
  const tierShare = (creator) => {
    const open = e.stints.filter((s) => s.creator === creator && s.removedDay === null);
    if (open.length === 0) return { above: 0, avg: 0, n: 0 };
    return {
      above: open.filter((s) => s.tier >= 1).length / open.length,
      avg: open.reduce((t, s) => t + e.multiplier(s), 0) / open.length,
      n: open.length,
    };
  };
  const ringAccounts = RING_ACCOUNTS.map(cp);
  const ringCreatorsAsFans = RING_CREATORS.map(cp);
  const total = fans.reduce((t, id) => t + cp(id), 0);
  const abusive = cp(PERSONAS.farmer) + cp(PERSONAS.replacer) + ringAccounts.reduce((a, b) => a + b, 0) + ringCreatorsAsFans.reduce((a, b) => a + b, 0);

  return {
    persona: {
      loyal: cp(PERSONAS.loyal),
      quiet: cp(PERSONAS.quiet),
      farmer: cp(PERSONAS.farmer),
      replacer: cp(PERSONAS.replacer),
      breaker: cp(PERSONAS.breaker),
      ringAccountAvg: ringAccounts.reduce((a, b) => a + b, 0) / ringAccounts.length,
      ringCreatorAsFanAvg: ringCreatorsAsFans.reduce((a, b) => a + b, 0) / ringCreatorsAsFans.length,
      backgroundMedianActive: median(bg.filter((m) => (log.activeDays.get(m.id) || []).length > 0).map((m) => cp(m.id))),
    },
    tiers: {
      loyalOnWeekly: currentMultiplier(e, PERSONAS.loyal, PERSONAS.weekly),
      quietOnWeekly: currentMultiplier(e, PERSONAS.quiet, PERSONAS.weekly),
      breakerOnWeekly: currentMultiplier(e, PERSONAS.breaker, PERSONAS.weekly),
      loyalBest: Math.max(...[...e.clique(PERSONAS.loyal).values()].map((s) => e.multiplier(s))),
      breakerBest: Math.max(...[...e.clique(PERSONAS.breaker).values()].map((s) => e.multiplier(s))),
      quietBest: Math.max(...[...e.clique(PERSONAS.quiet).values()].map((s) => e.multiplier(s))),
      weeklyFans: tierShare(PERSONAS.weekly),
      excessiveFans: tierShare(PERSONAS.excessive),
    },
    creators: {
      excessive: creatorCp.get(PERSONAS.excessive) || 0,
      weekly: creatorCp.get(PERSONAS.weekly) || 0,
      ringAvg: RING_CREATORS.reduce((t, id) => t + (creatorCp.get(id) || 0), 0) / RING_CREATORS.length,
      normalMedian: median(normalCreators.map((c) => creatorCp.get(c.id) || 0)),
      slotExcessive: slotValue(PERSONAS.excessive),
      slotWeekly: slotValue(PERSONAS.weekly),
      slotNormalMedian: median(normalCreators.map((c) => slotValue(c.id))),
    },
    concentration: {
      members: fans.length,
      total,
      top10: topShare(fans.map(cp)),
      gini: gini(fans.map(cp)),
      top10Background: topShare(bg.map((m) => cp(m.id))),
      giniBackground: gini(bg.map((m) => cp(m.id))),
    },
    issuance: {
      activeMembers: active.length,
      perActive30: activeCp.reduce((a, b) => a + b, 0) / Math.max(1, active.length),
      medianActive30: median(activeCp),
      bgPerActive30: bgActive.reduce((a, b) => a + b, 0) / Math.max(1, bgActive.length),
      bgMedianActive30: median(bgActive),
    },
    farming: {
      farmerToLoyal: cp(PERSONAS.farmer) / Math.max(1, cp(PERSONAS.loyal)),
      ringTotal: ringAccounts.reduce((a, b) => a + b, 0) + ringCreatorsAsFans.reduce((a, b) => a + b, 0),
      abusiveShare: abusive / Math.max(1, total),
      replacerRemovals: log.removals.get(PERSONAS.replacer) || 0,
      replacerAddsRefused: log.addsRefused.get(PERSONAS.replacer) || 0,
      replacerCliqueAtEnd: e.clique(PERSONAS.replacer).size,
      // Ledger entries beyond the first for the same member and post (must be 0).
      duplicateAwards: e.ledger.length - new Set(e.ledger.map((l) => `${l.fan}|${l.post}`)).size,
    },
    rejections: e.rejectionCounts(),
  };
}

// Review signals (never automatic penalties). Computed from the run's records only.
export function signals(result) {
  const { engine: e, log, days } = result;
  const world = result.world;
  const flagged = new Map();
  const flag = (id, s) => {
    if (!flagged.has(id)) flagged.set(id, new Set());
    flagged.get(id).add(s);
  };
  // S1 slot cycling: 8 or more Clique removals within 30 days.
  for (const [fan, list] of e.removals) {
    const sorted = [...list].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      if (sorted.filter((d) => d >= sorted[i] && d < sorted[i] + 30).length >= 8) {
        flag(fan, 'S1 slot cycling');
        break;
      }
    }
  }
  // S2 closed audience: a creator whose qualified audience is 15 accounts or fewer, all of whom
  // get at least 60% of their CP from that creator's cluster; members of that cluster are flagged.
  const fanCp = cpBy(e, 'fan');
  const pairCp = new Map();
  for (const l of e.ledger) pairCp.set(`${l.fan}|${l.creator}`, (pairCp.get(`${l.fan}|${l.creator}`) || 0) + l.cp);
  const audience = new Map();
  for (const l of e.ledger) {
    if (!audience.has(l.creator)) audience.set(l.creator, new Set());
    audience.get(l.creator).add(l.fan);
  }
  const suspectCreators = new Set();
  for (const [creator, fans] of audience) {
    if (fans.size > 15) continue;
    const dependent = [...fans].filter((f) => (pairCp.get(`${f}|${creator}`) || 0) / Math.max(1, fanCp.get(f) || 0) >= 0.2);
    const share = [...fans].filter((f) => {
      let fromCluster = 0;
      for (const [k, v] of pairCp) if (k.startsWith(`${f}|`) && audience.get(k.split('|')[1])?.size <= 15) fromCluster += v;
      return fromCluster / Math.max(1, fanCp.get(f) || 0) >= 0.6;
    });
    if (fans.size >= 3 && dependent.length === fans.size && share.length === fans.size) suspectCreators.add(creator);
  }
  for (const c of suspectCreators) {
    flag(c, 'S2 closed audience');
    for (const f of audience.get(c)) flag(f, 'S2 closed audience');
  }
  // S3 reciprocal: two accounts that each earn from the other's posts.
  for (const k of pairCp.keys()) {
    const [a, b] = k.split('|');
    if (pairCp.has(`${b}|${a}`)) {
      flag(a, 'S3 reciprocal');
      flag(b, 'S3 reciprocal');
    }
  }
  // S4 high volume posting: more than 6 posts a day on average over the run.
  for (const [creator, posts] of log.postsByCreator) if (posts.length / days > 6) flag(creator, 'S4 high volume posting');
  // S5 completionist: 97% or more of eligible posts counted, across 10 or more creators.
  for (const m of world.members) {
    let eligible = 0;
    let counted = 0;
    const creators = new Set();
    for (const s of e.stints.filter((x) => x.fan === m.id)) {
      const end = s.removedDay ?? days;
      for (const p of log.postsByCreator.get(s.creator)) {
        if (p.day >= s.addedDay && p.day < end) {
          eligible++;
          if (e.consumedByStint.get(s.id).has(p.id)) counted++;
        }
      }
      creators.add(s.creator);
    }
    if (creators.size >= 10 && eligible > 0 && counted / eligible >= 0.97) flag(m.id, 'S5 completionist');
  }
  return flagged;
}
