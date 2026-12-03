// Community and behaviour for the revised loyalty simulation. Deterministic:
// the world is built from a seeded generator and every behavioural choice is
// a hash of (seed, member, post, day), so every alternative sees the same
// people making the same choices and only the rules differ.
//
// Creator publishing frequencies (section 7.5): weekly, three a week, daily,
// several a day (5), repetitive low effort (12 a day, mostly near
// duplicates), fragmenting (one piece a day split into 5 posts) and
// coordinating with members (collusion rings, 6 a day).

import { ExtLoyaltyEngine } from './ext-engine.mjs';
import { hash01, mulberry32 } from './world.mjs';

export const FREQ = { weekly: 1, three: 3, daily: 7, several: 35, repetitive: 84, fragmenter: 35, ring: 42 };

export const GENUINE_KINDS = new Set(['ordinary', 'quiet', 'lowfreq', 'highfreq', 'returning', 'replayer']);
export const HIGH_KINDS = new Set(['high']);
export const ABUSIVE_KINDS = new Set(['fake', 'ring', 'ringCreator', 'cycler']);
export const classOf = (m) => (ABUSIVE_KINDS.has(m.kind) ? 'abusive' : HIGH_KINDS.has(m.kind) ? 'high' : 'genuine');

export const DEFAULT_MIX = {
  ordinary: 0.7,
  quiet: 0.08,
  high: 0.06,
  lowfreq: 0.04,
  highfreq: 0.04,
  returning: 0.03,
  replayer: 0.01,
  fake: 0.02,
  ring: 0.01,
  cycler: 0.01,
};

const pad = (n, w) => String(n).padStart(w, '0');

// response: creators' and fans' behavioural response to earning (a
// sensitivity assumption, not a forecast). postingMultiplier scales ordinary
// creators' posting; manufacturedShare of the extra posts are near duplicates
// made only for points; attentionExponent lowers the chance of viewing any one
// post when there are more (attention is finite); visitUplift raises
// ordinary fans' visit probability.
export const RESPONSE_NONE = { name: 'R0 none', postingMultiplier: 1, manufacturedShare: 0, attentionExponent: 0.4, visitUplift: 0 };
export const RESPONSE_MODERATE = { name: 'R1 moderate', postingMultiplier: 1.2, manufacturedShare: 0.2, attentionExponent: 0.4, visitUplift: 0.05 };
export const RESPONSE_STRONG = { name: 'R2 strong', postingMultiplier: 1.4, manufacturedShare: 0.3, attentionExponent: 0.4, visitUplift: 0.1 };

export function buildExtWorld({ seed = 20261203, members = 1000, mix = DEFAULT_MIX, pointsSensitiveShare = 0.3, response = RESPONSE_NONE } = {}) {
  const rng = mulberry32(seed);
  const creators = [];
  const nOrdinary = Math.max(24, Math.round(members / 8));
  const types = ['weekly', 'weekly', 'three', 'three', 'three', 'daily', 'daily', 'daily', 'several', 'several'];
  for (let i = 1; i <= nOrdinary; i++) {
    const type = types[Math.floor(rng() * types.length)];
    creators.push({ id: `c${pad(i, 5)}`, type, perWeek: FREQ[type], kind: 'normal', popularity: 1 / i, offset: Math.floor(rng() * 7) });
  }
  const nSpecial = Math.max(1, Math.round(members / 500));
  for (let i = 1; i <= nSpecial; i++) {
    creators.push({ id: `rep${pad(i, 3)}`, type: 'repetitive', perWeek: FREQ.repetitive, kind: 'repetitive', popularity: 0, offset: 0 });
    creators.push({ id: `frag${pad(i, 3)}`, type: 'fragmenter', perWeek: FREQ.fragmenter, kind: 'fragmenter', popularity: 0, offset: 0 });
  }
  const normal = creators.filter((c) => c.kind === 'normal');
  const special = creators.filter((c) => c.kind !== 'normal');
  const busiest = [...normal].sort((a, b) => b.perWeek - a.perWeek || a.id.localeCompare(b.id));
  const ofType = (t) => normal.filter((c) => c.type === t);
  const totalPop = normal.reduce((s, c) => s + c.popularity + 0.02, 0);
  const pickWeighted = (count, pool = normal) => {
    const chosen = new Set();
    const tp = pool === normal ? totalPop : pool.reduce((s, c) => s + c.popularity + 0.02, 0);
    let guard = 0;
    while (chosen.size < Math.min(count, pool.length) && guard++ < count * 50) {
      let r = rng() * tp;
      for (const c of pool) {
        r -= c.popularity + 0.02;
        if (r <= 0) {
          chosen.add(c.id);
          break;
        }
      }
    }
    return [...chosen];
  };

  // Allocate member kinds by largest remainder so small platforms still get every kind.
  const kinds = Object.keys(mix);
  const counts = Object.fromEntries(kinds.map((k) => [k, Math.floor(mix[k] * members)]));
  let left = members - Object.values(counts).reduce((a, b) => a + b, 0);
  for (const k of [...kinds].sort((a, b) => (mix[b] * members) % 1 - (mix[a] * members) % 1)) {
    if (left <= 0) break;
    counts[k]++;
    left--;
  }

  const out = [];
  let n = 0;
  const id = (k) => `${k}-${pad(++n, 6)}`;
  const withSpecial = (clique) => {
    for (const s of special) if (rng() < 0.1 && clique.length < 25) clique.push(s.id);
    return clique;
  };
  for (let i = 0; i < counts.ordinary; i++) {
    const clique = withSpecial(pickWeighted(3 + Math.floor(rng() * 13)));
    const churnDay = rng() < 0.1 ? 14 + Math.floor(rng() * 50) : null;
    const sensitive = rng() < pointsSensitiveShare;
    out.push({ id: id('ord'), kind: 'ordinary', clique, visit: 0.15 + rng() * 0.75, consume: 0.3 + rng() * 0.6, churnDay, pointsSensitive: sensitive, swapThreshold: 0.1 + rng() * 0.4 });
  }
  for (let i = 0; i < counts.quiet; i++) out.push({ id: id('quiet'), kind: 'quiet', clique: pickWeighted(5), visitDays: [0, 2, 4], consume: 0.7 });
  for (let i = 0; i < counts.high; i++) out.push({ id: id('high'), kind: 'high', clique: withSpecial(pickWeighted(25)).slice(0, 25), visit: 0.95, consume: 0.9 });
  for (let i = 0; i < counts.lowfreq; i++) {
    const pool = [...ofType('weekly'), ...ofType('three')];
    out.push({ id: id('low'), kind: 'lowfreq', clique: pickWeighted(6, pool), visit: 0.7, consume: 0.85, pointsSensitive: true, swapThreshold: 0.1 + rng() * 0.4 });
  }
  for (let i = 0; i < counts.highfreq; i++) {
    const pool = [...ofType('daily'), ...ofType('several')];
    out.push({ id: id('hf'), kind: 'highfreq', clique: pickWeighted(6, pool), visit: 0.85, consume: 0.8 });
  }
  for (let i = 0; i < counts.returning; i++) out.push({ id: id('ret'), kind: 'returning', clique: pickWeighted(10), visit: 0.8, consume: 0.8, breakDays: [21, 34] });
  for (let i = 0; i < counts.replayer; i++) out.push({ id: id('rpl'), kind: 'replayer', clique: pickWeighted(8), visit: 0.8, consume: 0.7, replays: 3, reopen: true });
  // Fake accounts: clusters of up to 10 controlled by one actor, automated
  // (views in bursts), holding the busiest creators plus the special ones.
  const fakeClique = [...busiest.slice(0, 25 - Math.min(2, special.length)).map((c) => c.id), ...special.slice(0, 2).map((c) => c.id)];
  for (let i = 0; i < counts.fake; i++) out.push({ id: id('fake'), kind: 'fake', clique: [...fakeClique], visit: 1, consume: 1, automated: true, cluster: Math.floor(i / 10) });
  // Collusion rings: 3 creators posting 6 a day, up to 10 member accounts each;
  // the ring's creators hold each other.
  const rings = Math.max(counts.ring > 0 ? 1 : 0, Math.ceil(counts.ring / 10));
  for (let r = 0; r < rings; r++) {
    const rc = [1, 2, 3].map((j) => `ring${pad(r + 1, 3)}-c${j}`);
    for (const cid of rc) creators.push({ id: cid, type: 'ring', perWeek: FREQ.ring, kind: 'ring', popularity: 0, offset: 0 });
    for (const cid of rc) out.push({ id: cid, kind: 'ringCreator', clique: rc.filter((x) => x !== cid), visit: 1, consume: 1 });
    const size = Math.min(10, counts.ring - r * 10);
    for (let i = 0; i < size; i++) out.push({ id: id('ring'), kind: 'ring', clique: [...rc], visit: 1, consume: 1 });
  }
  for (let i = 0; i < counts.cycler; i++) {
    out.push({ id: id('cyc'), kind: 'cycler', clique: busiest.slice(0, 25).map((c) => c.id), visit: 1, consume: 1, cycle: { everyDays: 3, swap: 5 } });
  }
  const resp = response || RESPONSE_NONE;
  if (resp.postingMultiplier !== 1 || resp.visitUplift) {
    const attention = Math.pow(resp.postingMultiplier, -(resp.attentionExponent || 0));
    for (const m of out) {
      if (ABUSIVE_KINDS.has(m.kind)) continue;
      if (m.consume !== undefined) m.consume *= attention;
      if (m.visit !== undefined && m.visit < 1) m.visit = Math.min(0.98, m.visit * (1 + resp.visitUplift));
    }
  }
  return { seed, creators, members: out, busiest: busiest.map((c) => c.id), byId: new Map(creators.map((c) => [c.id, c])), response: resp };
}

// Posts a creator publishes on a day: [{ meta }].
export function postsFor(world, c, day) {
  const base = basePostsFor(c, day);
  const r = world.response;
  if (!r || r.postingMultiplier === 1 || c.kind !== 'normal') return base;
  // Extra posts from the creator's response, spread over the week.
  const x = ((r.postingMultiplier - 1) * c.perWeek) / 7;
  const n = Math.floor(x) + (hash01(world.seed, 'extra', c.id, day) < x - Math.floor(x) ? 1 : 0);
  for (let i = 0; i < n; i++) base.push(hash01(world.seed, 'manuf', c.id, day, i) < r.manufacturedShare ? { manufactured: true } : { extra: true });
  return base;
}

function basePostsFor(c, day) {
  const wd = (day + (c.offset || 0)) % 7;
  switch (c.type) {
    case 'weekly':
      return wd === 2 ? [{}] : [];
    case 'three':
      return wd === 0 || wd === 2 || wd === 4 ? [{}] : [];
    case 'daily':
      return [{}];
    case 'several':
    case 'ring':
      return Array.from({ length: c.type === 'ring' ? 6 : 5 }, () => ({}));
    case 'repetitive':
      // 3 originals a day, then 9 near duplicates of them.
      return Array.from({ length: 12 }, (_, i) => (i < 3 ? {} : { dupOfIndex: i % 3 }));
    case 'fragmenter':
      // One piece a day split into 5 posts minutes apart.
      return Array.from({ length: 5 }, (_, i) => (i === 0 ? {} : { fragmentOfIndex: 0 }));
    default:
      return [];
  }
}

function visits(world, m, day) {
  if (m.churnDay != null && day >= m.churnDay) return false;
  if (m.breakDays && day >= m.breakDays[0] && day <= m.breakDays[1]) return false;
  if (m.visitDays) return m.visitDays.includes(day % 7);
  return hash01(world.seed, 'visit', m.id, day) < m.visit;
}

// Closed audience scan (collusion): creators with at most maxAudience fans,
// every one of whom earns at least clusterShare of their points from
// small-audience creators. Returns the set of accounts to hold for review.
export function collusionScan(engine, cfg, fromDay, toDay) {
  const c = cfg.integrity.collusion;
  const fanTotal = new Map();
  const pair = new Map();
  const audience = new Map();
  // The ledger is appended in day order: start at the first row of fromDay.
  const L = engine.ledger;
  let lo = 0;
  let hi = L.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (L[mid].day < fromDay) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < L.length; i++) {
    const l = L[i];
    if (l.kind !== 'post' || l.day > toDay) continue;
    fanTotal.set(l.fan, (fanTotal.get(l.fan) || 0) + l.cp);
    const k = `${l.fan}|${l.creator}`;
    pair.set(k, (pair.get(k) || 0) + l.cp);
    if (!audience.has(l.creator)) audience.set(l.creator, new Set());
    audience.get(l.creator).add(l.fan);
  }
  const small = new Set([...audience].filter(([, f]) => f.size <= c.maxAudience).map(([k]) => k));
  const fromSmall = new Map();
  for (const [k, v] of pair) {
    const [f, cr] = k.split('|');
    if (small.has(cr)) fromSmall.set(f, (fromSmall.get(f) || 0) + v);
  }
  const flagged = new Set();
  for (const cr of small) {
    const fans = [...audience.get(cr)];
    if (fans.length < 3) continue;
    if (fans.every((f) => (fromSmall.get(f) || 0) / Math.max(1, fanTotal.get(f) || 0) >= c.clusterShare)) {
      flagged.add(cr);
      for (const f of fans) flagged.add(f);
    }
  }
  return flagged;
}

// Runs one configuration. opts.swaps: Map(memberId -> [{ day, remove, add }])
// for points-sensitive members who replace a creator.
export function runExt(world, cfg, days = 84, opts = {}) {
  const e = new ExtLoyaltyEngine({ ...cfg, seed: world.seed });
  const log = { postsByCreator: new Map(), activeDays: new Map(), removals: new Map(), addsRefused: new Map(), swapsDone: new Map(), reviews: [] };
  const membersById = new Map(world.members.map((m) => [m.id, m]));
  for (const m of world.members) for (const c of m.clique) e.add(m.id, c, 0);
  for (const c of world.creators) log.postsByCreator.set(c.id, []);
  const viewed = new Set();
  const pendingAdds = new Map(); // member -> [creator] waiting for a slot
  const reviewsDue = []; // { day, fan }
  const integ = cfg.integrity || {};
  let seq = 0;
  for (let day = 0; day < days; day++) {
    // 0. Resolve reviews due today. Reviewers are assumed accurate: confirmed
    // only for truly abusive accounts (an assumption, stated in the report).
    for (const r of reviewsDue.filter((x) => x.day === day)) {
      const m = membersById.get(r.fan);
      const abusive = m ? ABUSIVE_KINDS.has(m.kind) && m.kind !== 'cycler' : true;
      e.resolve(r.fan, day, abusive, integ.reversalLookbackDays);
      log.reviews.push({ fan: r.fan, day, confirmed: abusive });
    }
    // 1. Clique changes: the slot cycler, and points-sensitive swaps.
    for (const m of world.members) {
      if (m.cycle && day > 0 && day % m.cycle.everyDays === 0) {
        const current = [...e.clique(m.id).values()].sort((a, b) => a.addedDay - b.addedDay || a.id - b.id);
        for (const s of current.slice(0, m.cycle.swap)) {
          e.remove(m.id, s.creator, day, 'choice');
          log.removals.set(m.id, (log.removals.get(m.id) || 0) + 1);
        }
        const inClique = new Set(e.clique(m.id).keys());
        const recent = new Set(current.slice(0, m.cycle.swap).map((s) => s.creator));
        let added = 0;
        for (const cid of world.busiest) {
          if (added >= m.cycle.swap || inClique.has(cid) || recent.has(cid)) continue;
          const r = e.add(m.id, cid, day);
          if (r.ok) added++;
          else {
            log.addsRefused.set(m.id, (log.addsRefused.get(m.id) || 0) + 1);
            break;
          }
        }
      }
      const plan = opts.swaps && opts.swaps.get(m.id);
      if (plan) {
        for (const s of plan.filter((x) => x.day === day)) {
          if (e.remove(m.id, s.remove, day, 'choice').ok) {
            if (!pendingAdds.has(m.id)) pendingAdds.set(m.id, []);
            pendingAdds.get(m.id).push(s.add);
            log.swapsDone.set(m.id, (log.swapsDone.get(m.id) || 0) + 1);
          }
        }
      }
      const pend = pendingAdds.get(m.id);
      if (pend && pend.length) {
        const r = e.add(m.id, pend[0], day);
        if (r.ok || r.reason === 'already_in_clique') pend.shift();
      }
    }
    // 2. Publishing.
    for (const c of world.creators) {
      const list = log.postsByCreator.get(c.id);
      const today = [];
      for (const p of postsFor(world, c, day)) {
        const pid = `p${++seq}`;
        const meta = {};
        if (p.dupOfIndex !== undefined) {
          // A near duplicate of one of the creator's originals of the last 3 days.
          const originals = list.filter((x) => x.day >= day - 2 && !x.meta.dupOf && !x.meta.fragmentOf);
          if (originals.length) meta.dupOf = originals[Math.floor(hash01(world.seed, 'dup', pid) * originals.length)].id;
        }
        if (p.fragmentOfIndex !== undefined && today[p.fragmentOfIndex]) meta.fragmentOf = today[p.fragmentOfIndex];
        if (p.manufactured) {
          // Made only for points: a near duplicate of the creator's latest original.
          const orig = [...list].reverse().find((x) => !x.meta.dupOf && !x.meta.fragmentOf && x.day >= day - 14);
          if (orig) meta.dupOf = orig.id;
          meta.manufactured = true;
        }
        if (p.extra) meta.extra = true;
        e.publish(pid, c.id, day, meta);
        list.push({ id: pid, day, meta });
        today.push(pid);
      }
    }
    // 3. Consumption.
    for (const m of world.members) {
      if (!visits(world, m, day)) continue;
      let k = 0;
      for (const cid of [...e.clique(m.id).keys()].sort()) {
        const list = log.postsByCreator.get(cid);
        for (let i = list.length - 1; i >= 0 && list[i].day >= day - cfg.eligibilityDays; i--) {
          const p = list[i];
          const vk = `${m.id}|${p.id}`;
          if (viewed.has(vk)) {
            // Re-opening an already viewed post (scenario 8): never a second award.
            if (m.reopen && hash01(world.seed, 'reopen', m.id, p.id, day) < 0.3) e.consume(m.id, p.id, day, `${m.id}:${p.id}:${day}:reopen`, { hour: 8 });
            continue;
          }
          if (hash01(world.seed, 'consume', m.id, p.id) >= m.consume) continue;
          viewed.add(vk);
          const hour = m.automated ? 3 : 8 + Math.floor(k / 30);
          const ev = `${m.id}:${p.id}:${day}`;
          for (let r = 0; r < (m.replays || 1); r++) e.consume(m.id, p.id, day, ev, { hour });
          k++;
        }
      }
      if (k > 0) log.activeDays.set(m.id, [...(log.activeDays.get(m.id) || []), day]);
    }
    // 4. End of week: consistency, then integrity scans.
    if (day % 7 === 6) {
      const w = Math.floor(day / 7);
      e.endOfWeek(w);
      if (integ.accountIntegrity) {
        const a = integ.accountIntegrity;
        for (const m of world.members) {
          if (e.heldAccounts.has(m.id) || e.resolved.has(m.id)) continue;
          if (m.kind === 'fake') {
            if (day >= a.minAgeDays && hash01(world.seed, 'acct', m.id, w) < a.weeklyDetectRate) {
              if (e.hold(m.id, day, 'account_integrity')) reviewsDue.push({ day: day + integ.reviewLagDays, fan: m.id });
            }
          } else if (a.falsePositiveWeekly && hash01(world.seed, 'acctfp', m.id, w) < a.falsePositiveWeekly) {
            if (e.hold(m.id, day, 'account_integrity')) reviewsDue.push({ day: day + integ.reviewLagDays, fan: m.id });
          }
        }
      }
      if (integ.collusion && w + 1 >= integ.collusion.minWeeks) {
        for (const f of collusionScan(e, cfg, day - 27, day)) {
          if (!membersById.has(f)) continue;
          if (e.hold(f, day, 'collusion')) reviewsDue.push({ day: day + integ.reviewLagDays, fan: f });
        }
      }
      // Slot cycling is a review signal only; the cooldown is the control.
      for (const [fan, n] of log.removals) if (n >= 8) e.intervene(fan, 'signal:slot_cycling');
    }
  }
  return { engine: e, log, days, world, cfg };
}
