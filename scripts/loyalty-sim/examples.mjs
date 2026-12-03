#!/usr/bin/env node
// Worked examples for founder review (docs/sp-mvp-ext-001/06-LOYALTY-REWARDS.md,
// section "Worked examples"). Scripted, fully deterministic scenarios run
// through the same engine as the simulation. ILLUSTRATIVE values only.
//   node scripts/loyalty-sim/examples.mjs

import { LoyaltyEngine } from './engine.mjs';
import { A_NORM, B, C } from './configs.mjs';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const mult = (e, fan, creator) => `x${e.multiplier(e.clique(fan).get(creator))}`;
const reasonText = {
  pair_weekly_cap: 'no: weekly limit for this creator reached (still counts toward loyalty)',
  pair_daily_cap: 'no: daily limit for this creator reached (still counts toward loyalty)',
  already_counted: 'no: already counted',
  replayed_event: 'no: repeated event',
  published_before_join: 'no: published before you added this creator',
  outside_window: 'no: older than 7 days',
  member_weekly_cap: 'no: your weekly limit reached',
  member_daily_cap: 'no: your daily limit reached',
};

// Runs whole weeks: posts[c] is the list of weekdays (0..6) creator c posts on,
// views(week, creator, postIndex) says whether the fan views that post on its day.
function weeks(config, { creators, weeksCount, views, joinWeek = {} }) {
  const e = new LoyaltyEngine(config);
  const rows = [];
  for (let w = 0; w < weeksCount; w++) {
    for (const [c] of creators) if ((joinWeek[c] ?? 0) === w) e.add('fan', c, 7 * w);
    const earned = Object.fromEntries(creators.map(([c]) => [c, 0]));
    for (let d = 0; d < 7; d++) {
      const day = 7 * w + d;
      for (const [c, postDays] of creators) {
        postDays.forEach((pd, i) => {
          if (pd !== d) return;
          const id = `${c}-${w}-${i}`;
          e.publish(id, c, day);
          if (e.clique('fan').has(c) && views(w, c, i)) {
            const r = e.consume('fan', id, day);
            if (r.awarded) earned[c] += r.entry.cp;
          }
        });
      }
    }
    e.endOfWeek(w);
    rows.push({ w, earned, state: Object.fromEntries(creators.map(([c]) => [c, e.clique('fan').get(c) ? { ...e.clique('fan').get(c) } : null])) });
  }
  return { e, rows };
}

export function examples() {
  const out = [];

  // ------------------------------------------------------------------ 1
  {
    // Jordan follows Maya (daily), Theo (Mon, Wed, Fri) and, since week 4, Ada (Wednesdays).
    // Weeks 0 to 5 Jordan views everything, so Maya and Theo reach x2; Ada is still x1.
    const cfg = C;
    const e = new LoyaltyEngine(cfg);
    e.add('fan', 'Maya', 0);
    e.add('fan', 'Theo', 0);
    let n = 0;
    for (let w = 0; w < 6; w++) {
      if (w === 4) e.add('fan', 'Ada', 28);
      for (let d = 0; d < 7; d++) {
        const day = 7 * w + d;
        const post = (c) => {
          const id = `old${++n}`;
          e.publish(id, c, day);
          e.consume('fan', id, day);
        };
        post('Maya');
        if ([0, 2, 4].includes(d)) post('Theo');
        if (w >= 4 && d === 2) post('Ada');
      }
      e.endOfWeek(w);
    }
    let balance = e.ledger.reduce((s, l) => s + l.cp, 0);
    const start = balance;
    const rows = [];
    const W = 6;
    const pub = (c, d, label) => e.publish(label, c, 7 * W + d);
    const act = (d, what, fn) => {
      let shown = '0';
      let note = '';
      if (fn) {
        const r = fn();
        if (r.awarded) {
          balance += r.entry.cp;
          shown = `+${r.entry.cp}`;
          note = `x${r.entry.multiplier} tier`;
        } else note = reasonText[r.reason] || r.reason;
      } else note = 'not a loyalty action';
      rows.push([DAYS[d], what, shown, String(balance), note]);
    };
    for (let d = 0; d < 7; d++) {
      pub('Maya', d, `M${d}`);
      if ([0, 2, 4].includes(d)) pub('Theo', d, `T${d}`);
      if (d === 2) pub('Ada', d, 'A2');
    }
    const day = (d) => 7 * W + d;
    act(0, "Views Maya's new post", () => e.consume('fan', 'M0', day(0), 'ev-M0'));
    act(0, "Likes Maya's post");
    act(0, "Views Theo's new post", () => e.consume('fan', 'T0', day(0), 'ev-T0'));
    act(1, "Views Maya's new post", () => e.consume('fan', 'M1', day(1), 'ev-M1'));
    act(1, 'Writes a comment on it');
    act(1, "Opens Monday's Maya post again", () => e.consume('fan', 'M0', day(1), 'ev-M0b'));
    act(2, "Views Maya's new post", () => e.consume('fan', 'M2', day(2), 'ev-M2'));
    act(2, "Views Theo's new post", () => e.consume('fan', 'T2', day(2), 'ev-T2'));
    act(2, "Views Ada's weekly post", () => e.consume('fan', 'A2', day(2), 'ev-A2'));
    act(3, "Views Maya's new post (her 4th this week)", () => e.consume('fan', 'M3', day(3), 'ev-M3'));
    act(4, "Views Theo's new post", () => e.consume('fan', 'T4', day(4), 'ev-T4'));
    act(4, 'Saves it');
    act(5, 'Does not open the app');
    act(6, "Catches up on Maya's Friday post", () => e.consume('fan', 'M4', day(6), 'ev-M4'));
    act(6, 'The app resends that view after a network retry', () => e.consume('fan', 'M4', day(6), 'ev-M4'));
    out.push('#### Example 1 data: Jordan, a genuine loyal fan, one week under C\n');
    out.push(`Starting balance ${start} CP (earned in weeks 1 to 6). Maya and Theo: x2. Ada (added 2 weeks ago): x1.\n`);
    out.push(table(['Day', 'What Jordan does', 'Shown at once', 'Confirmed balance', 'Why'], rows));
    out.push(`\nWeek total: +${balance - start} CP.`);
  }

  // ------------------------------------------------------------------ 2
  {
    const cfg = C;
    const r = weeks(cfg, {
      creators: [
        ['Theo', [0, 2, 4]],
        ['Ada', [2]],
      ],
      weeksCount: 8,
      // Views when they open the app; misses one of Theo's three posts every other week.
      views: (w, c, i) => !(c === 'Theo' && i === 2 && w % 2 === 1),
    });
    out.push('\n#### Example 2 data: Sam, a quiet consumer under C (views only; no likes or comments)\n');
    out.push(
      table(
        ['Week', 'Theo (3 a week): CP', 'Theo multiplier next week', 'Ada (weekly): CP', 'Ada multiplier next week'],
        r.rows.map(({ w, earned, state }) => [String(w + 1), String(earned.Theo), `x${C.tiers[state.Theo.tier].multiplier}`, String(earned.Ada), `x${C.tiers[state.Ada.tier].multiplier}`]),
      ),
    );
    out.push(`\nTotal after 8 weeks: ${r.e.ledger.reduce((s, l) => s + l.cp, 0)} CP from 2 creators.`);
  }

  // ------------------------------------------------------------------ 3
  for (const cfg of [C, B]) {
    // One fan and Theo (Mon, Wed, Fri) over 12 weeks: steady, a 2 week break, back,
    // a weak week, then a 3 week absence, then back.
    const viewed = (w, i) => {
      if (w === 4 || w === 5) return false; // a 2 week break (weeks 5 and 6)
      if (w === 7) return i < 2; // 2 of 3: still at least half
      if (w >= 8 && w <= 10) return false; // a 3 week absence (weeks 9 to 11)
      return true;
    };
    const r = weeks(cfg, { creators: [['Theo', [0, 2, 4]]], weeksCount: 12, views: (w, c, i) => viewed(w, i) });
    const s = r.e.clique('fan').get('Theo');
    const judged = new Map(s.history.map((h) => [h.week, h]));
    out.push(`\n#### Example 3 data (${cfg.name}): one member and one creator who posts 3 times a week, 12 weeks\n`);
    out.push(
      table(
        ['Week', 'Posts viewed', 'CP earned', 'Week judged at the end of this week', 'Share of latest posts viewed', 'Result', 'Credit', 'Multiplier next week'],
        r.rows.map(({ w, earned, state }) => {
          const h = judged.get(w - 1);
          const viewedCount = [0, 1, 2].filter((i) => viewed(w, i)).length;
          return [
            String(w + 1),
            `${viewedCount} of 3`,
            String(earned.Theo),
            h ? `week ${w}` : 'none yet',
            h && h.rollingShare != null ? `${Math.round(h.rollingShare * 100)}%` : '',
            h ? { qualified: 'consistent', missed: 'missed', neutral_no_posts: 'neutral' }[h.result] || h.result : '',
            String(state.Theo.credit),
            `x${cfg.tiers[state.Theo.tier].multiplier}`,
          ];
        }),
      ),
    );
  }

  // ------------------------------------------------------------------ 4
  {
    const creators = [
      ['Daily', [0, 1, 2, 3, 4, 5, 6]],
      ['ThreeAWeek', [0, 2, 4]],
      ['Weekly', [2]],
    ];
    const rows = [];
    for (const cfg of [A_NORM, B, C]) {
      const r = weeks(cfg, { creators, weeksCount: 8, views: () => true });
      for (const [c] of creators) {
        const total = r.rows.reduce((s, x) => s + x.earned[c], 0);
        const firstStep = r.rows.find((x) => x.state[c].tier >= 1);
        const top = r.rows.find((x) => x.state[c].tier === cfg.tiers.length - 1);
        rows.push([
          cfg.name,
          c.replace('ThreeAWeek', '3 a week'),
          String(r.rows[0].earned[c]),
          String(r.rows[7].earned[c]),
          String(total),
          firstStep ? `week ${firstStep.w + 2}` : 'not in 8 weeks',
          top ? `week ${top.w + 2} (x${cfg.tiers[cfg.tiers.length - 1].multiplier})` : `not in 8 weeks (x${cfg.tiers[cfg.tiers.length - 1].multiplier})`,
        ]);
      }
    }
    out.push('\n#### Example 4 data: one fan who views every new post of three creators, 8 weeks\n');
    out.push(table(['Config', 'Creator', 'CP in week 1', 'CP in week 8', 'CP in 8 weeks', 'First step up from', 'Top tier from'], rows));
  }

  // ------------------------------------------------------------------ 6
  {
    const e = new LoyaltyEngine(C);
    for (let i = 1; i <= 25; i++) e.add('fan', `c${i}`, 0);
    // c1 reaches x2 first.
    for (let w = 0; w < 6; w++) {
      e.publish(`x${w}`, 'c1', 7 * w);
      e.consume('fan', `x${w}`, 7 * w);
      e.endOfWeek(w);
    }
    const rows = [];
    const step = (when, what, r) => rows.push([when, what, r]);
    step('Day 42', 'Clique is full (25). c1 is at x2', mult(e, 'fan', 'c1'));
    step('Day 42', 'Removes c2 (changed their mind)', `allowed; freed slot ${e.remove('fan', 'c2', 42).cooldown === 'slot_locked' ? 'locked until day 56' : 'free'}`);
    step('Day 43', 'Tries to add c26', e.add('fan', 'c26', 43).reason === 'cooldown' ? 'refused: slot cooling down until day 56' : 'added');
    step('Day 56', 'Tries to add c26 again', e.add('fan', 'c26', 56).ok ? 'added, starts at x1' : 'refused');
    step('Day 57', 'Removes c1 (was x2)', `allowed; ${e.remove('fan', 'c1', 57).cooldown === 'slot_locked' ? 'slot locked until day 71' : 'no lock'}`);
    step('Day 60', 'Tries to re-add c1', e.add('fan', 'c1', 60).reason === 'cooldown' ? 'refused: slot cooling down' : 'added');
    const back = e.add('fan', 'c1', 71);
    step('Day 71', 'Re-adds c1', back.ok ? `added at x${e.multiplier(back.stint)}: tier restarts, nothing transferred` : 'refused');
    step('Day 72', 'Blocks c3', `allowed; ${e.remove('fan', 'c3', 72, 'block').cooldown === 'none' ? 'no cooldown' : 'cooldown'}`);
    step('Day 72', 'Adds c27 in that slot', e.add('fan', 'c27', 72).ok ? 'added at once' : 'refused');
    step('Day 73', 'Reports c4', `allowed; ${e.remove('fan', 'c4', 73, 'report').cooldown === 'none' ? 'no cooldown' : 'cooldown'}`);
    step('Day 74', 'c5 is removed by moderation for harming members', `${e.remove('fan', 'c5', 74, 'creator_harm').cooldown === 'none' ? 'no cooldown' : 'cooldown'}`);
    step('Day 74', 'Adds c28 and c29', [e.add('fan', 'c28', 74), e.add('fan', 'c29', 74)].every((x) => x.ok) ? 'both added at once' : 'refused');
    out.push('\n#### Example 6 data: Clique replacement under C\n');
    out.push(table(['When', 'What the member does', 'Result'], rows));
  }
  return out.join('\n');
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) console.log(examples());
