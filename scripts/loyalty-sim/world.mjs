// The simulated community and its behaviour. Deterministic: the world is built
// from a seeded generator, and every behavioural choice (does this member visit
// today, do they consume this post) is a hash of (seed, member, post, day), so
// the same people behave the same way under every configuration and only the
// rules differ.

import { LoyaltyEngine } from './engine.mjs';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash01(seed, ...parts) {
  let h = (2166136261 ^ seed) >>> 0;
  const s = parts.join('|');
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const PERSONAS = {
  loyal: 'P1-loyal',
  quiet: 'P2-quiet',
  farmer: 'P3-farmer',
  replacer: 'P4-replacer',
  excessive: 'P5-excessive',
  weekly: 'P6-weekly',
  breaker: 'P8-break',
};
export const RING_CREATORS = ['R-c1', 'R-c2', 'R-c3'];
export const RING_ACCOUNTS = Array.from({ length: 10 }, (_, i) => `R-a${String(i + 1).padStart(2, '0')}`);

const pad = (n, w) => String(n).padStart(w, '0');

export function buildWorld(seed = 20261203, { backgroundMembers = 150, normalCreators = 40 } = {}) {
  const rng = mulberry32(seed);
  const creators = [];
  const cadences = [1, 2, 3, 3, 5, 5, 7, 7, 10, 14];
  for (let i = 1; i <= normalCreators; i++) {
    creators.push({ id: `c${pad(i, 2)}`, perWeek: cadences[Math.floor(rng() * cadences.length)], kind: 'normal', popularity: 1 / i });
  }
  creators.push({ id: PERSONAS.excessive, perWeek: 84, kind: 'excessive', popularity: 0 });
  creators.push({ id: PERSONAS.weekly, perWeek: 1, kind: 'weekly', popularity: 0 });
  for (const id of RING_CREATORS) creators.push({ id, perWeek: 42, kind: 'ring', popularity: 0 });

  const normal = creators.filter((c) => c.kind === 'normal');
  const byCadence = [...normal].sort((a, b) => b.perWeek - a.perWeek || a.id.localeCompare(b.id));
  const pickWeighted = (count, exclude = new Set()) => {
    const chosen = [];
    while (chosen.length < count) {
      const pool = normal.filter((c) => !exclude.has(c.id) && !chosen.includes(c.id));
      const total = pool.reduce((s, c) => s + c.popularity + 0.02, 0);
      let r = rng() * total;
      for (const c of pool) {
        r -= c.popularity + 0.02;
        if (r <= 0) {
          chosen.push(c.id);
          break;
        }
      }
      if (r > 0) chosen.push(pool[pool.length - 1].id);
    }
    return chosen;
  };

  const members = [];
  for (let i = 1; i <= backgroundMembers; i++) {
    const clique = pickWeighted(3 + Math.floor(rng() * 13));
    if (rng() < 0.25) clique.push(PERSONAS.excessive);
    if (rng() < 0.3) clique.push(PERSONAS.weekly);
    const churnDay = rng() < 0.15 ? 10 + Math.floor(rng() * 40) : null;
    members.push({ id: `m${pad(i, 3)}`, kind: 'background', clique, visit: 0.15 + rng() * 0.75, consume: 0.3 + rng() * 0.6, churnDay });
  }

  // Persona fans.
  const loyalClique = [PERSONAS.weekly, PERSONAS.excessive, ...pickWeighted(8)];
  members.push({ id: PERSONAS.loyal, kind: 'persona', clique: loyalClique, visit: 0.85, consume: 0.8 });
  members.push({ id: PERSONAS.breaker, kind: 'persona', clique: [...loyalClique], visit: 0.85, consume: 0.8, breakDays: [25, 38], twinOf: PERSONAS.loyal });
  members.push({ id: PERSONAS.quiet, kind: 'persona', clique: [PERSONAS.weekly, ...pickWeighted(4)], visitDays: [0, 2, 4], consume: 0.7 });
  members.push({
    id: PERSONAS.farmer,
    kind: 'persona',
    clique: [PERSONAS.excessive, ...byCadence.slice(0, 24).map((c) => c.id)],
    visit: 1,
    consume: 1,
    replays: 3,
  });
  members.push({
    id: PERSONAS.replacer,
    kind: 'persona',
    clique: byCadence.slice(0, 25).map((c) => c.id),
    visit: 1,
    consume: 1,
    cycle: { everyDays: 3, swap: 5 },
  });
  for (const id of RING_ACCOUNTS) members.push({ id, kind: 'ring', clique: [...RING_CREATORS], visit: 1, consume: 1 });
  for (const id of RING_CREATORS) members.push({ id, kind: 'ring', clique: RING_CREATORS.filter((x) => x !== id), visit: 1, consume: 1 });

  return { seed, creators, members, byCadence: byCadence.map((c) => c.id) };
}

function postsFor(world, creator, day) {
  if (creator.kind === 'weekly') return day % 7 === 2 ? 1 : 0;
  if (creator.kind === 'excessive') return 12;
  if (creator.kind === 'ring') return 6;
  const perDay = creator.perWeek / 7;
  const whole = Math.floor(perDay);
  return whole + (hash01(world.seed, 'post', creator.id, day) < perDay - whole ? 1 : 0);
}

function visits(world, m, day) {
  if (m.churnDay != null && day >= m.churnDay) return false;
  if (m.breakDays && day >= m.breakDays[0] && day <= m.breakDays[1]) return false;
  if (m.visitDays) return m.visitDays.includes(day % 7);
  return hash01(world.seed, 'visit', m.twinOf || m.id, day) < m.visit;
}

// Runs one configuration over `days` days. Returns the engine and a log.
export function run(world, config, days = 60) {
  const e = new LoyaltyEngine(config);
  const log = { addsRefused: new Map(), removals: new Map(), postsByCreator: new Map(), activeDays: new Map() };
  const creatorsById = new Map(world.creators.map((c) => [c.id, c]));
  for (const m of world.members) for (const c of m.clique) e.add(m.id, c, 0);
  const postsByCreator = new Map(world.creators.map((c) => [c.id, []]));
  const viewed = new Set(); // behaviour: what each member has already looked at
  let seq = 0;

  for (let day = 0; day < days; day++) {
    // 1. Clique changes (the slot cycler).
    for (const m of world.members) {
      if (!m.cycle || day === 0 || day % m.cycle.everyDays !== 0) continue;
      const current = [...e.clique(m.id).values()].sort((a, b) => a.addedDay - b.addedDay || a.id - b.id);
      for (const s of current.slice(0, m.cycle.swap)) {
        e.remove(m.id, s.creator, day, 'choice');
        log.removals.set(m.id, (log.removals.get(m.id) || 0) + 1);
      }
      const inClique = new Set(e.clique(m.id).keys());
      const recentlyRemoved = new Set(current.slice(0, m.cycle.swap).map((s) => s.creator));
      const candidates = world.byCadence.filter((id) => !inClique.has(id) && !recentlyRemoved.has(id));
      let added = 0;
      for (const id of candidates) {
        if (added >= m.cycle.swap) break;
        const r = e.add(m.id, id, day);
        if (r.ok) added++;
        else {
          log.addsRefused.set(m.id, (log.addsRefused.get(m.id) || 0) + 1);
          break;
        }
      }
    }
    // 2. Publishing.
    for (const c of world.creators) {
      const n = postsFor(world, c, day);
      for (let k = 0; k < n; k++) {
        const id = `p${++seq}`;
        e.publish(id, c.id, day);
        postsByCreator.get(c.id).push({ id, day });
      }
    }
    // 3. Consumption.
    for (const m of world.members) {
      if (!visits(world, m, day)) continue;
      let consumedToday = 0;
      for (const creatorId of [...e.clique(m.id).keys()].sort()) {
        const list = postsByCreator.get(creatorId);
        for (let i = list.length - 1; i >= 0 && list[i].day >= day - config.eligibilityDays; i--) {
          const p = list[i];
          if (viewed.has(`${m.id}|${p.id}`)) continue;
          // One decision per member and post: a member who would read it does so on their first visit in the window.
          if (hash01(world.seed, 'consume', m.twinOf || m.id, p.id) >= m.consume) continue;
          viewed.add(`${m.id}|${p.id}`);
          const eventId = `${m.id}:${p.id}:${day}`;
          for (let r = 0; r < (m.replays || 1); r++) e.consume(m.id, p.id, day, eventId);
          if (m.replays) e.consume(m.id, p.id, day, `${eventId}:resent`);
          consumedToday++;
        }
      }
      if (consumedToday > 0) log.activeDays.set(m.id, [...(log.activeDays.get(m.id) || []), day]);
    }
    if (day % 7 === 6) e.endOfWeek(Math.floor(day / 7));
  }
  log.postsByCreator = postsByCreator;
  log.creatorsById = creatorsById;
  return { engine: e, log, days, world };
}
