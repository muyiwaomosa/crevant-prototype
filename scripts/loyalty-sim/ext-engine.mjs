// Two-component loyalty engine for the revised strategy (founder direction of
// December 3, second message, section 7). A plain JavaScript model used only
// by the simulation: not production code, and no value here is approved.
//
// It extends the first-round engine (engine.mjs) and keeps its Clique,
// eligibility, consistency, grace and replacement rules, and adds:
//   * base points and bonus points as two separate components of one award,
//     both in the same Connection Points currency;
//   * five bonus structures (none, multiplier, limited boosted posts,
//     diminishing rate, weekly consistency bonus, and the first-round
//     "tier on the total" used by ED = Configuration C);
//   * ordinary limits (only ED uses them) kept apart from emergency controls;
//   * abuse-targeted integrity: canonical posts (near duplicates and
//     fragments), a technical rate limit, account holds, review and
//     auditable reversals;
//   * a member absence allowance (a week with no activity at all is paused,
//     not missed), in addition to creator silence being neutral.
//
// Every ledger row is append-only: { kind, fan, creator, post, day, base,
// bonus, cp, status }. kind is 'post', 'weekly_bonus' or 'reversal'; status is
// 'confirmed' or 'held'; a held row later gets a 'released' or a 'reversal'
// row. Deterministic: no randomness of its own; detection draws use hash01.

import { LoyaltyEngine } from './engine.mjs';
import { hash01 } from './world.mjs';

export const BONUS_MODES = ['none', 'multiplier', 'boost_limited', 'diminishing', 'weekly_bonus', 'tier_total'];

// Turns an ext config into the first-round engine's shape (tiers from the
// progression levels) so the inherited consistency and grace code applies.
export function toEngineConfig(cfg) {
  return {
    ...cfg,
    base: cfg.base.points,
    tiers: cfg.progression.levels.map((l) => ({ weeks: l.credits, multiplier: l.multiplier ?? 1 })),
    caps: {},
  };
}

export class ExtLoyaltyEngine extends LoyaltyEngine {
  constructor(cfg) {
    super(toEngineConfig(cfg));
    this.ext = cfg;
    this.seed = cfg.seed ?? 1;
    this.canonicalOf = new Map(); // postId -> canonical id
    this.postMeta = new Map(); // postId -> meta (dupOf, fragmentOf)
    this.counters = new Map(); // generic counters keyed by string
    this.activeWeeks = new Map(); // fan -> Set(week) with any qualified consumption
    this.pausesUsed = new Map(); // stintId -> [weeks paused]
    this.heldAccounts = new Map(); // fan -> { since, reason }
    this.resolved = new Map(); // fan -> 'reversed' | 'released'
    this.notes = new Map(); // reason -> count (awarded but with a note, e.g. bonus_limit_reached)
    this.interventions = new Map(); // fan -> Set(intervention)
  }

  bump(key, by = 1) {
    const v = (this.counters.get(key) || 0) + by;
    this.counters.set(key, v);
    return v;
  }

  count(key) {
    return this.counters.get(key) || 0;
  }

  note(reason) {
    this.notes.set(reason, (this.notes.get(reason) || 0) + 1);
  }

  intervene(fan, what) {
    if (!this.interventions.has(fan)) this.interventions.set(fan, new Set());
    this.interventions.get(fan).add(what);
  }

  // ------------------------------------------------------------- content
  // meta.dupOf: the creator's earlier post this one nearly duplicates.
  // meta.fragmentOf: the first fragment of one piece split into several posts.
  publish(postId, creator, day, meta = {}) {
    const integ = this.ext.integrity || {};
    let canonical = postId;
    if (meta.dupOf && integ.nearDuplicate && hash01(this.seed, 'dupdetect', postId) < integ.nearDuplicate.detectRate) {
      canonical = this.canonicalOf.get(meta.dupOf) || meta.dupOf;
    }
    if (meta.fragmentOf && integ.fragmentation && hash01(this.seed, 'fragdetect', postId) < integ.fragmentation.detectRate) {
      canonical = this.canonicalOf.get(meta.fragmentOf) || meta.fragmentOf;
    }
    this.canonicalOf.set(postId, canonical);
    this.postMeta.set(postId, meta);
    if (canonical === postId) {
      super.publish(postId, creator, day);
    } else {
      // A detected near duplicate or fragment is not a new canonical post: it
      // is visible but neither eligible nor part of the creator's cadence.
      this.posts.set(postId, { id: postId, creator, day, canonical });
    }
  }

  multiplierOf(stint) {
    return this.ext.progression.levels[stint.tier].multiplier ?? 1;
  }

  statusName(stint) {
    return this.ext.progression.levels[stint.tier].name;
  }

  // ---------------------------------------------------------- consumption
  // meta.hour: hour bucket of the view (rate limit). Returns the award or the
  // reason there is none, exactly like the first-round engine.
  consume(fan, postId, day, eventId, meta = {}) {
    const reject = (reason) => {
      this.rejections.set(reason, (this.rejections.get(reason) || 0) + 1);
      return { awarded: false, reason };
    };
    if (eventId !== undefined) {
      if (this.seenEvents.has(eventId)) return reject('replayed_event');
      this.seenEvents.add(eventId);
    }
    const post = this.posts.get(postId);
    if (!post) return reject('unknown_post');
    if (post.creator === fan) return reject('own_content');
    if (this.resolved.get(fan) === 'reversed') return reject('account_suspended');
    if (day < post.day) return reject('before_publication');
    const stint = this.clique(fan).get(post.creator);
    if (!stint) return reject('not_in_clique');
    if (day - post.day > this.cfg.eligibilityDays) return reject('outside_window');
    if (this.cfg.requirePublishedAfterJoin && post.day < stint.addedDay) return reject('published_before_join');
    const canonical = this.canonicalOf.get(postId) || postId;
    const integ = this.ext.integrity || {};
    // Technical rate limit: more qualified views in one hour than a person can make.
    if (integ.rateLimitPerHour && meta.hour !== undefined) {
      if (this.bump(`rate|${fan}|${day}|${meta.hour}`) > integ.rateLimitPerHour) {
        this.intervene(fan, 'rate_limit');
        return reject('rate_limited');
      }
    }
    const key = `${fan}|${canonical}`;
    if (this.decided.has(key)) return reject(canonical === postId ? 'already_counted' : 'not_new_content');
    if (canonical !== postId) {
      // The canonical post itself may not have been viewed yet: the first
      // view of any version counts once, as the canonical post.
      this.decided.add(key);
      const canonPost = this.posts.get(canonical);
      if (!canonPost || day - canonPost.day > this.cfg.eligibilityDays || canonPost.day < stint.addedDay) {
        this.intervene(fan, 'not_new_content');
        return reject('not_new_content');
      }
    } else {
      this.decided.add(key);
    }
    const week = Math.floor(day / 7);
    if (!this.activeWeeks.has(fan)) this.activeWeeks.set(fan, new Set());
    this.activeWeeks.get(fan).add(week);
    // Counts toward consistency whether or not a limit stops the award.
    this.consumedByStint.get(stint.id).set(canonical, day);

    const base = this.ext.base;
    const bonusCfg = this.ext.bonus;
    const em = this.ext.emergency || {};
    const caps = base.caps || {};
    const pw = `${stint.id}|${week}`;
    const nth = this.count(`pairposts|${pw}`) + 1; // this post's rank among rewarded posts this week
    if (caps.pairPerWeek && nth > caps.pairPerWeek) {
      this.intervene(fan, 'ordinary_limit');
      return reject('pair_weekly_cap');
    }

    const basePts = Math.round(base.points * (em.baseFactor ?? 1));
    const mult = this.multiplierOf(stint);
    let bonus = 0;
    const extra = basePts * (mult - 1);
    if (!em.bonusSuspended) {
      switch (bonusCfg.mode) {
        case 'multiplier':
          bonus = Math.round(extra);
          break;
        case 'tier_total':
          bonus = Math.round(basePts * mult) - basePts;
          break;
        case 'boost_limited': {
          if (extra > 0) {
            const used = this.count(`boosted|${pw}`);
            if (used < bonusCfg.boostedPostsPerWeek) {
              bonus = Math.round(extra);
            } else {
              this.note('bonus_limit_reached');
            }
          }
          break;
        }
        case 'diminishing': {
          const sched = bonusCfg.schedule;
          let factor = 0;
          for (const step of sched) if (nth >= step.from) factor = step.factor;
          bonus = Math.round(extra * factor);
          if (extra > 0 && factor < 1) this.note(factor === 0 ? 'bonus_rate_zero' : 'bonus_rate_reduced');
          break;
        }
        default:
          bonus = 0;
      }
    } else if (extra > 0 && bonusCfg.mode !== 'none') {
      this.note('emergency_bonus_paused');
    }
    let cp = basePts + bonus;
    // Ordinary member limit (ED only), on the total as in Configuration C.
    const mw = `${fan}|w${week}`;
    if (caps.memberPerWeek && this.count(`membercp|${mw}`) + cp > caps.memberPerWeek) {
      this.intervene(fan, 'ordinary_limit');
      return reject('member_weekly_cap');
    }
    // Emergency controls: off in normal operation.
    if (em.memberWeeklyCeiling && this.count(`membercp|${mw}`) + cp > em.memberWeeklyCeiling) {
      this.intervene(fan, 'emergency_member_ceiling');
      return reject('emergency_member_ceiling');
    }
    if (em.relationshipWeeklyCeiling && this.count(`paircp|${pw}`) + cp > em.relationshipWeeklyCeiling) {
      this.intervene(fan, 'emergency_relationship_ceiling');
      return reject('emergency_relationship_ceiling');
    }
    if (em.creatorWeeklyCeiling && this.count(`creatorcp|${post.creator}|${week}`) + cp > em.creatorWeeklyCeiling) {
      this.intervene(fan, 'emergency_creator_ceiling');
      return reject('emergency_creator_ceiling');
    }
    if (em.platformWeeklyBudget && this.count(`platformcp|${week}`) + cp > em.platformWeeklyBudget) {
      this.intervene(fan, 'emergency_platform_budget');
      return reject('emergency_platform_budget');
    }

    this.bump(`pairposts|${pw}`);
    if (bonus > 0) this.bump(`boosted|${pw}`);
    this.bump(`membercp|${mw}`, cp);
    this.bump(`creatorcp|${post.creator}|${week}`, cp);
    this.bump(`paircp|${pw}`, cp);
    this.bump(`platformcp|${week}`, cp);
    const status = this.heldAccounts.has(fan) ? 'held' : 'confirmed';
    const entry = { kind: 'post', fan, creator: post.creator, post: canonical, day, base: basePts, bonus, cp, multiplier: mult, stint: stint.id, status };
    this.ledger.push(entry);
    return { awarded: true, entry, held: status === 'held' };
  }

  // ---------------------------------------------------------- consistency
  endOfWeek(w) {
    this.currentWeekEnd = w;
    super.endOfWeek(w);
  }

  apply(stint, week, result, detail) {
    const g = this.cfg.grace || {};
    let r = result;
    // Member absence allowance: a judged week with no qualified view at all
    // (from any creator) is paused, not missed, up to absenceWeeks per window.
    if (r === 'missed' && g.absenceWeeks) {
      const active = this.activeWeeks.get(stint.fan);
      if (!active || !active.has(week)) {
        const used = (this.pausesUsed.get(stint.id) || []).filter((x) => x > week - (g.absenceWindowWeeks || 12));
        if (used.length < g.absenceWeeks) {
          this.pausesUsed.set(stint.id, [...(this.pausesUsed.get(stint.id) || []), week]);
          r = 'neutral_absent';
        }
      }
    }
    super.apply(stint, week, r, detail);
    const bonusCfg = this.ext.bonus;
    const em = this.ext.emergency || {};
    if (bonusCfg.mode === 'weekly_bonus' && r === 'qualified' && !em.bonusSuspended && this.resolved.get(stint.fan) !== 'reversed') {
      const level = this.ext.progression.levels[stint.tier];
      let pts = level.weeklyBonus || 0;
      if (pts <= 0) return;
      const day = (this.currentWeekEnd ?? week + 1) * 7 + 6;
      const bw = `${stint.fan}|bw${this.currentWeekEnd}`;
      if (bonusCfg.memberWeeklyBudget) {
        const left = bonusCfg.memberWeeklyBudget - this.count(`bonusbudget|${bw}`);
        if (left <= 0) {
          this.note('bonus_limit_reached');
          return;
        }
        if (pts > left) {
          pts = left;
          this.note('bonus_limit_reached');
        }
      }
      if (em.memberWeeklyCeiling && this.count(`membercp|${stint.fan}|w${this.currentWeekEnd}`) + pts > em.memberWeeklyCeiling) {
        this.intervene(stint.fan, 'emergency_member_ceiling');
        this.rejections.set('emergency_member_ceiling', (this.rejections.get('emergency_member_ceiling') || 0) + 1);
        return;
      }
      this.bump(`bonusbudget|${bw}`, pts);
      this.bump(`membercp|${stint.fan}|w${this.currentWeekEnd}`, pts);
      this.bump(`platformcp|${this.currentWeekEnd}`, pts);
      const status = this.heldAccounts.has(stint.fan) ? 'held' : 'confirmed';
      this.ledger.push({ kind: 'weekly_bonus', fan: stint.fan, creator: stint.creator, post: null, day, base: 0, bonus: pts, cp: pts, multiplier: 1, stint: stint.id, status });
    }
  }

  // ------------------------------------------------------------- integrity
  // An account under review: new awards are recorded as held (shown to the
  // member as pending), never as confirmed points.
  hold(fan, day, reason) {
    if (this.heldAccounts.has(fan) || this.resolved.has(fan)) return false;
    this.heldAccounts.set(fan, { since: day, reason });
    this.intervene(fan, `held:${reason}`);
    return true;
  }

  // Review outcome. Confirmed abuse reverses every award of the account from
  // `lookbackDays` before the hold onward, as new negative rows (auditable),
  // and the account earns nothing more. A cleared account has its held rows
  // released and continues normally.
  resolve(fan, day, confirmed, lookbackDays = 365) {
    const h = this.heldAccounts.get(fan);
    if (!h) return;
    this.heldAccounts.delete(fan);
    if (confirmed) {
      const from = h.since - lookbackDays;
      const rows = this.ledger.filter((l) => l.fan === fan && l.kind !== 'reversal' && l.day >= from && !l.reversed);
      for (const l of rows) {
        l.reversed = true;
        const heldOrigin = l.status === 'held';
        // A held award never reached the confirmed balance: it is withheld.
        if (heldOrigin) l.status = 'withheld';
        this.ledger.push({ kind: 'reversal', fan, creator: l.creator, post: l.post, day, base: -l.base, bonus: -l.bonus, cp: -l.cp, multiplier: 1, stint: l.stint, status: 'confirmed', reason: h.reason, heldOrigin });
      }
      this.resolved.set(fan, 'reversed');
      this.intervene(fan, `reversed:${h.reason}`);
    } else {
      for (const l of this.ledger) if (l.fan === fan && l.status === 'held') l.status = 'confirmed';
      this.resolved.set(fan, 'released');
      this.intervene(fan, `released:${h.reason}`);
    }
  }

  // Net points per fan. mode 'confirmed' excludes held rows (the member's
  // confirmed balance); 'gross' counts every award before reversals.
  pointsBy(key = 'fan', { from = 0, to = Infinity, mode = 'confirmed', component = 'cp' } = {}) {
    const out = new Map();
    for (const l of this.ledger) {
      if (l.day < from || l.day > to) continue;
      if (mode === 'gross' && l.kind === 'reversal') continue;
      if (mode === 'confirmed' && (l.status === 'held' || l.status === 'withheld' || l.heldOrigin)) continue;
      const k = l[key];
      out.set(k, (out.get(k) || 0) + l[component]);
    }
    return out;
  }

  noteCounts() {
    return Object.fromEntries([...this.notes.entries()].sort());
  }
}
