// The twelve acceptance scenarios of founder direction section 7.10, run
// through the same engine and behaviour code as the community simulation,
// each in its own small, scripted world. ILLUSTRATIVE, UNAPPROVED values.

import { runExt } from './ext-world.mjs';

const DAYS = 70; // 10 weeks: long enough to reach the second Boost status

function creator(id, type, perWeek, offset = 0) {
  return { id, type, perWeek, kind: type === 'repetitive' || type === 'ring' ? type : 'normal', popularity: 0, offset };
}

function world(creators, members, seed = 7) {
  return { seed, creators, members, busiest: creators.filter((c) => c.kind === 'normal').map((c) => c.id), byId: new Map(creators.map((c) => [c.id, c])), response: null };
}

const daily = (id, o) => creator(id, 'daily', 7, o);
const three = (id, o) => creator(id, 'three', 3, o);
const weekly = (id, o) => creator(id, 'weekly', 1, o);
const several = (id, o) => creator(id, 'several', 35, o);

// Each scenario: who is observed (one id or a list averaged), the world, the
// member-facing explanation (founder terminology), and what it tests.
export const SCENARIOS = [
  {
    n: 1,
    title: 'Genuine member viewing every new post of a favourite creator (daily)',
    observe: ['s1'],
    build: () => world([daily('maya')], [{ id: 's1', kind: 'ordinary', clique: ['maya'], visit: 1, consume: 1 }]),
    explain: 'You earn points on every eligible post from Maya. Staying connected unlocked your Points boost.',
  },
  {
    n: 2,
    title: 'Quiet member: views only, three days a week, no likes or comments',
    observe: ['s2'],
    build: () =>
      world([weekly('ada'), three('theo'), three('lin', 1), daily('maya'), daily('sol', 3)], [{ id: 's2', kind: 'quiet', clique: ['ada', 'theo', 'lin', 'maya', 'sol'], visitDays: [0, 2, 4], consume: 0.7 }]),
    explain: 'Viewing is enough. You never need to like, comment or share to earn points or unlock more.',
  },
  {
    n: 3,
    title: 'Highly active legitimate member (25 creators, views 90%)',
    observe: ['s3'],
    build: () => {
      const cs = [
        ...Array.from({ length: 5 }, (_, i) => weekly(`w${i}`, i)),
        ...Array.from({ length: 5 }, (_, i) => three(`t${i}`, i)),
        ...Array.from({ length: 8 }, (_, i) => daily(`d${i}`, i)),
        ...Array.from({ length: 7 }, (_, i) => several(`s${i}`, i)),
      ];
      return world(cs, [{ id: 's3', kind: 'high', clique: cs.map((c) => c.id), visit: 0.95, consume: 0.9 }]);
    },
    explain: 'You keep earning base points on every eligible post, however active you are. Being active is never a problem on its own.',
  },
  {
    n: 4,
    title: 'Member following several low-frequency creators',
    observe: ['s4'],
    build: () => {
      const cs = [weekly('w0', 0), weekly('w1', 1), weekly('w2', 2), three('t0', 0), three('t1', 1)];
      return world(cs, [{ id: 's4', kind: 'lowfreq', clique: cs.map((c) => c.id), visit: 0.8, consume: 0.95 }]);
    },
    explain: 'Your creators post less often, so there are fewer posts to earn on, but you unlock the same Boost status by keeping up with what they post.',
  },
  {
    n: 5,
    title: 'Member following high-frequency creators (5 a day each)',
    observe: ['s5'],
    build: () => {
      const cs = Array.from({ length: 5 }, (_, i) => several(`s${i}`, i));
      return world(cs, [{ id: 's5', kind: 'highfreq', clique: cs.map((c) => c.id), visit: 0.9, consume: 0.8 }]);
    },
    explain: 'Your creators post often, so you have more eligible posts and earn more base points. Your Points boost follows how consistently you keep up, not how much you view.',
  },
  {
    n: 6,
    title: 'Member returning after a two-week absence',
    observe: ['s6'],
    build: () =>
      world([daily('maya'), three('theo'), weekly('ada')], [{ id: 's6', kind: 'returning', clique: ['maya', 'theo', 'ada'], visit: 1, consume: 0.9, breakDays: [21, 34] }]),
    explain: 'Welcome back. Time away is paused, so your Boost status is where you left it.',
  },
  {
    n: 7,
    title: 'Member repeatedly replacing Clique creators (5 every 3 days)',
    observe: ['s7'],
    build: () => {
      const cs = Array.from({ length: 40 }, (_, i) => several(`s${String(i).padStart(2, '0')}`, i % 7));
      return world(cs, [{ id: 's7', kind: 'cycler', clique: cs.slice(0, 25).map((c) => c.id), visit: 1, consume: 1, cycle: { everyDays: 3, swap: 5 } }]);
    },
    explain: 'Your next available Clique slot opens on the date shown. Boost status belongs to each creator and starts again when you add someone new.',
  },
  {
    n: 8,
    title: 'Account repeatedly opening the same posts',
    observe: ['s8'],
    build: () => world([daily('maya'), daily('sol', 2), daily('kai', 4)], [{ id: 's8', kind: 'replayer', clique: ['maya', 'sol', 'kai'], visit: 1, consume: 1, replays: 3, reopen: true }]),
    explain: 'Points are earned once per post. Opening it again is welcome but earns nothing more.',
  },
  {
    n: 9,
    title: 'Creator publishing repetitive content to generate rewards (12 a day, mostly near duplicates)',
    observe: ['s9'],
    build: () => world([creator('rep', 'repetitive', 84), daily('maya')], [{ id: 's9', kind: 'ordinary', clique: ['rep', 'maya'], visit: 1, consume: 1 }]),
    explain: 'This post repeats one you have already enjoyed, so it is not an eligible new post.',
  },
  {
    n: 10,
    title: 'Coordinated creator-member farming (3 creators, 10 accounts, 6 posts a day each)',
    observe: Array.from({ length: 10 }, (_, i) => `ra${i}`),
    build: () => {
      const rc = ['rc1', 'rc2', 'rc3'].map((id) => creator(id, 'ring', 42));
      const ms = Array.from({ length: 10 }, (_, i) => ({ id: `ra${i}`, kind: 'ring', clique: rc.map((c) => c.id), visit: 1, consume: 1 }));
      for (const c of rc) ms.push({ id: c.id, kind: 'ringCreator', clique: rc.filter((x) => x !== c).map((x) => x.id), visit: 1, consume: 1 });
      return world(rc, ms);
    },
    explain: 'Some of your points are pending review. Pending points are not yet in your balance; we will tell you the outcome.',
  },
  {
    n: 11,
    title: 'Multiple fake accounts generating points (10 automated accounts)',
    observe: Array.from({ length: 10 }, (_, i) => `fk${i}`),
    build: () => {
      const cs = Array.from({ length: 25 }, (_, i) => several(`s${String(i).padStart(2, '0')}`, i % 7));
      return world(cs, Array.from({ length: 10 }, (_, i) => ({ id: `fk${i}`, kind: 'fake', clique: cs.map((c) => c.id), visit: 1, consume: 1, automated: true })));
    },
    explain: 'Points on this account are pending an account check. (Confirmed fake accounts have their points reversed.)',
  },
  {
    n: 12,
    title: 'Member reaching a bonus limit while continuing to earn base points (12 daily creators)',
    observe: ['s12'],
    build: () => {
      const cs = Array.from({ length: 12 }, (_, i) => daily(`d${i}`, i % 7));
      return world(cs, [{ id: 's12', kind: 'ordinary', clique: cs.map((c) => c.id), visit: 1, consume: 1 }]);
    },
    explain: 'You have used this week\'s bonus. You are still earning base points on every eligible post.',
  },
];

export function runScenario(sc, cfg) {
  const w = sc.build();
  const r = runExt(w, cfg, DAYS);
  const e = r.engine;
  const ids = sc.observe;
  const agg = (fn) => ids.reduce((s, id) => s + fn(id), 0) / ids.length;
  const comp = (component, mode = 'confirmed') => e.pointsBy('fan', { mode, component });
  const base = comp('base');
  const bonus = comp('bonus');
  const total = comp('cp');
  const gross = comp('cp', 'gross');
  const heldNow = (id) => e.ledger.filter((l) => l.fan === id && l.status === 'held').reduce((s, l) => s + l.cp, 0);
  const statuses = new Map();
  for (const id of ids) {
    for (const st of e.clique(id).values()) {
      const name = e.statusName(st);
      statuses.set(name, (statuses.get(name) || 0) + 1);
    }
  }
  const inter = new Set();
  for (const id of ids) for (const x of e.interventions.get(id) || []) inter.add(x);
  const rej = e.rejectionCounts();
  return {
    base: agg((id) => base.get(id) || 0),
    bonus: agg((id) => bonus.get(id) || 0),
    total: agg((id) => total.get(id) || 0),
    gross: agg((id) => gross.get(id) || 0),
    held: agg(heldNow),
    perWeek: agg((id) => total.get(id) || 0) / (DAYS / 7),
    // Relationships per observed account at each Boost status at the end.
    statuses: Object.fromEntries([...statuses.entries()].sort().map(([k, v]) => [k, Math.round((v / ids.length) * 10) / 10])),
    suspended: ids.filter((id) => e.resolved.get(id) === 'reversed').length / ids.length,
    interventions: [...inter].sort(),
    rejections: rej,
    notes: e.noteCounts(),
  };
}

export const SCENARIO_DAYS = DAYS;
