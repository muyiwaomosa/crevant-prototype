// Measures for the revised loyalty simulation. Pure functions of a run.

import { gini, topShare, median } from './metrics.mjs';
import { classOf } from './ext-world.mjs';
import { ExtLoyaltyEngine } from './ext-engine.mjs';

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const sum = (xs) => xs.reduce((a, b) => a + b, 0);

export function summarizeExt(result) {
  const { engine: e, log, days, world } = result;
  const confirmed = e.pointsBy('fan', { mode: 'confirmed' });
  const gross = e.pointsBy('fan', { mode: 'gross' });
  const baseBy = e.pointsBy('fan', { mode: 'confirmed', component: 'base' });
  const bonusBy = e.pointsBy('fan', { mode: 'confirmed', component: 'bonus' });
  const ids = world.members.map((m) => m.id);
  const cls = new Map(world.members.map((m) => [m.id, classOf(m)]));
  const pts = (id) => confirmed.get(id) || 0;
  const total = sum(ids.map(pts));
  const grossTotal = sum(ids.map((id) => gross.get(id) || 0));
  const byClass = { genuine: 0, high: 0, abusive: 0 };
  const grossByClass = { genuine: 0, high: 0, abusive: 0 };
  for (const id of ids) {
    byClass[cls.get(id)] += pts(id);
    grossByClass[cls.get(id)] += gross.get(id) || 0;
  }
  const held = sum(e.ledger.filter((l) => l.status === 'held').map((l) => l.cp));
  const reversed = -sum(e.ledger.filter((l) => l.kind === 'reversal').map((l) => l.cp));

  // Last 28 days, scaled to 30: steady state issuance per active member.
  const from = days - 28;
  const last = e.pointsBy('fan', { from, to: days - 1, mode: 'confirmed' });
  const isActive = (id) => (log.activeDays.get(id) || []).some((d) => d >= from);
  const activeIds = ids.filter(isActive);
  const per30 = (id) => ((last.get(id) || 0) * 30) / 28;
  const activeBy = (c) => activeIds.filter((id) => cls.get(id) === c).map(per30);
  const kindMedian = (kind) => median(world.members.filter((m) => m.kind === kind && isActive(m.id)).map((m) => per30(m.id)));
  const creatorLast = e.pointsBy('creator', { from, to: days - 1, mode: 'confirmed' });
  const creatorsActive = world.creators.filter((c) => (log.postsByCreator.get(c.id) || []).length > 0);
  const perCreator30 = creatorsActive.map((c) => ((creatorLast.get(c.id) || 0) * 30) / 28);

  // Genuine members touched by an ordinary limit or an emergency control.
  const genuineIds = ids.filter((id) => cls.get(id) !== 'abusive');
  const touched = (what) => genuineIds.filter((id) => [...(e.interventions.get(id) || [])].some((x) => x.startsWith(what))).length;
  const limitedGenuine = new Set();
  for (const id of genuineIds) {
    const s = e.interventions.get(id);
    if (s && [...s].some((x) => x.startsWith('emergency'))) limitedGenuine.add(id);
  }
  // Relationship and activity measures (genuine and high activity members only).
  const authentic = new Set(ids.filter((id) => cls.get(id) !== 'abusive'));
  const weeks = new Map(); // week -> count of active creator-consumer connections
  let qualified = 0; // qualified interactions in the last 28 days
  const reach = { low: [0, 0], daily: [0, 0], several: [0, 0] }; // [at Boost or above, open relationships]
  for (const st of e.stints) {
    if (!authentic.has(st.fan)) continue;
    const seen = new Set();
    for (const d of e.consumedByStint.get(st.id).values()) {
      if (d >= from) qualified++;
      const w = Math.floor(d / 7);
      if (w >= Math.floor(from / 7) && !seen.has(w)) {
        seen.add(w);
        weeks.set(w, (weeks.get(w) || 0) + 1);
      }
    }
    if (st.removedDay === null) {
      const t = world.byId.get(st.creator)?.type;
      const g = t === 'weekly' || t === 'three' ? 'low' : t === 'daily' ? 'daily' : t === 'several' ? 'several' : null;
      if (g) {
        reach[g][1]++;
        if (st.tier >= 1) reach[g][0]++;
      }
    }
  }
  const fullWeeks = [...weeks.entries()].filter(([w]) => (w + 1) * 7 <= days).map(([, v]) => v);
  let authenticPosts = 0;
  let manufacturedPosts = 0;
  let manufacturedCaught = 0;
  for (const [c, list] of log.postsByCreator) {
    for (const p of list) {
      if (p.day < from) continue;
      if (p.meta.manufactured) {
        manufacturedPosts++;
        if (e.canonicalOf.get(p.id) !== p.id) manufacturedCaught++;
      } else if (!p.meta.dupOf && !p.meta.fragmentOf && world.byId.get(c)?.kind === 'normal') authenticPosts++;
    }
  }
  const lastAuthentic = sum([...authentic].map((id) => last.get(id) || 0));
  const flow = {
    waccc: mean(fullWeeks), // Weekly Active Creator-Consumer Connections
    qualified30: (qualified * 30) / 28,
    authenticPosts30: (authenticPosts * 30) / 28,
    manufacturedPosts30: (manufacturedPosts * 30) / 28,
    manufacturedCaught: manufacturedPosts ? manufacturedCaught / manufacturedPosts : 1,
    authenticPoints30: (lastAuthentic * 30) / 28,
    totalPoints30: (sum(ids.map((id) => last.get(id) || 0)) * 30) / 28,
    activeAuthentic: activeIds.filter((id) => authentic.has(id)).length,
    activeCreators: creatorsActive.filter((c) => c.kind === 'normal').length,
    reachLow: reach.low[0] / Math.max(1, reach.low[1]),
    reachDaily: reach.daily[0] / Math.max(1, reach.daily[1]),
    reachSeveral: reach.several[0] / Math.max(1, reach.several[1]),
  };
  flow.pointsPerQualified = flow.authenticPoints30 / Math.max(1, flow.qualified30);
  flow.pointsPerConnectionWeek = (flow.authenticPoints30 * 7) / 30 / Math.max(1, flow.waccc);
  return {
    flow,
    total,
    grossTotal,
    held,
    reversed,
    base: sum(ids.map((id) => baseBy.get(id) || 0)),
    bonus: sum(ids.map((id) => bonusBy.get(id) || 0)),
    byClass,
    grossByClass,
    abusiveShare: byClass.abusive / Math.max(1, total),
    abusiveShareGross: grossByClass.abusive / Math.max(1, grossTotal),
    top1: topShare(ids.map(pts), 0.01),
    top10: topShare(ids.map(pts), 0.1),
    gini: gini(ids.map(pts)),
    activeMembers: activeIds.length,
    perActive30: mean(activeIds.map(per30)),
    medianActive30: median(activeIds.map(per30)),
    genuineMedian30: median(activeBy('genuine')),
    genuineMean30: mean(activeBy('genuine')),
    highMedian30: median(activeBy('high')),
    abusiveMean30: mean(activeBy('abusive')),
    kindMedian30: Object.fromEntries(['ordinary', 'quiet', 'high', 'lowfreq', 'highfreq', 'returning', 'replayer', 'fake', 'ring', 'cycler'].map((k) => [k, kindMedian(k)])),
    perCreator30Mean: mean(perCreator30),
    perCreator30Median: median(perCreator30),
    per30ByMember: new Map(ids.map((id) => [id, per30(id)])),
    genuineHeld: touched('held'),
    genuineLimited: touched('ordinary_limit'),
    genuineEmergency: limitedGenuine.size,
    genuineCount: genuineIds.length,
    rejections: e.rejectionCounts(),
    notes: e.noteCounts(),
    duplicateAwards:
      e.ledger.filter((l) => l.kind === 'post').length - new Set(e.ledger.filter((l) => l.kind === 'post').map((l) => `${l.fan}|${l.post}`)).size,
    reviews: log.reviews.length,
    reviewsConfirmed: log.reviews.filter((r) => r.confirmed).length,
  };
}

// Points a week from one Clique slot, for a fan who views every new post of a
// creator with the given posting pattern, in weeks 9 to 12 (steady state).
// patterns: posts per day as an array of 7 (one week, repeated).
export const PATTERNS = {
  weekly: [0, 0, 1, 0, 0, 0, 0],
  three: [1, 0, 1, 0, 1, 0, 0],
  daily: [1, 1, 1, 1, 1, 1, 1],
  several: [5, 5, 5, 5, 5, 5, 5],
  twelve: [12, 12, 12, 12, 12, 12, 12],
};

export function slotValue(cfg, pattern, { weeks = 12, measureFrom = 8, coverage = 1 } = {}) {
  const e = new ExtLoyaltyEngine({ ...cfg, integrity: {}, emergency: {} });
  e.add('fan', 'cr', 0);
  let n = 0;
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const day = 7 * w + d;
      for (let k = 0; k < pattern[d]; k++) {
        const id = `p${n++}`;
        e.publish(id, 'cr', day);
        // View a share `coverage` of posts, spread evenly.
        if (Math.floor((n) * coverage) > Math.floor((n - 1) * coverage)) e.consume('fan', id, day);
      }
    }
    e.endOfWeek(w);
  }
  const from = measureFrom * 7;
  const pts = e.pointsBy('fan', { from, mode: 'confirmed' }).get('fan') || 0;
  const bonus = e.pointsBy('fan', { from, mode: 'confirmed', component: 'bonus' }).get('fan') || 0;
  const s = e.clique('fan').get('cr');
  const nw = weeks - measureFrom;
  return { perWeek: pts / nw, basePerWeek: (pts - bonus) / nw, bonusPerWeek: bonus / nw, status: e.statusName(s), credit: s.credit };
}
