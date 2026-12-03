// Clique loyalty award engine (SP-MVP-EXT-001 WP5): a plain JavaScript model
// of the PROPOSED rules in docs/sp-mvp-ext-001/06-LOYALTY-REWARDS.md, used
// only by the behavioural simulation. It is not production code and nothing
// here is an approved value: every number comes from a config object.
//
// Time is counted in whole days from 0. Week w covers days 7w to 7w+6.
// Everything is deterministic: the engine has no randomness of its own.

export const SAFETY_REASONS = new Set(['block', 'report', 'creator_harm', 'creator_left']);

export class LoyaltyEngine {
  constructor(config) {
    this.cfg = config;
    this.posts = new Map(); // postId -> { id, creator, day }
    this.postsByCreatorWeek = new Map(); // `${creator}|${week}` -> [postId]
    this.cliques = new Map(); // fan -> Map(creator -> stint)
    this.stints = []; // every stint ever opened, open or closed
    this.slotLocks = new Map(); // fan -> [unlockDay]
    this.freeSwaps = new Map(); // fan -> [day used]
    this.removals = new Map(); // fan -> [day]
    this.seenEvents = new Set();
    this.decided = new Set(); // `${fan}|${post}`: qualified once, rewarded or not, never again
    this.consumedByStint = new Map(); // stintId -> Map(postId -> day)
    this.dayCp = new Map(); // `${fan}|${day}` and `${fan}|w${week}` -> CP
    this.pairDay = new Map(); // `${stintId}|${day}` -> rewarded posts
    this.pairWeek = new Map(); // `${stintId}|${week}` -> rewarded posts
    this.ledger = [];
    this.rejections = new Map();
    this.nextStint = 1;
  }

  // ---------------------------------------------------------------- content
  publish(postId, creator, day) {
    if (this.posts.has(postId)) throw new Error(`duplicate post ${postId}`);
    this.posts.set(postId, { id: postId, creator, day });
    const key = `${creator}|${Math.floor(day / 7)}`;
    if (!this.postsByCreatorWeek.has(key)) this.postsByCreatorWeek.set(key, []);
    this.postsByCreatorWeek.get(key).push(postId);
  }

  // ----------------------------------------------------------------- Clique
  clique(fan) {
    if (!this.cliques.has(fan)) this.cliques.set(fan, new Map());
    return this.cliques.get(fan);
  }

  activeLocks(fan, day) {
    return (this.slotLocks.get(fan) || []).filter((u) => u > day).length;
  }

  capacityLeft(fan, day) {
    return this.cfg.cliqueCapacity - this.clique(fan).size - this.activeLocks(fan, day);
  }

  add(fan, creator, day) {
    if (fan === creator) return { ok: false, reason: 'self' };
    const c = this.clique(fan);
    if (c.has(creator)) return { ok: false, reason: 'already_in_clique' };
    if (this.capacityLeft(fan, day) <= 0) {
      return { ok: false, reason: this.activeLocks(fan, day) > 0 && c.size < this.cfg.cliqueCapacity ? 'cooldown' : 'clique_full' };
    }
    // A new stint always starts at the first tier: no transfer, no restoration on rejoining.
    const stint = { id: this.nextStint++, fan, creator, addedDay: day, removedDay: null, credit: 0, tier: 0, history: [] };
    c.set(creator, stint);
    this.stints.push(stint);
    this.consumedByStint.set(stint.id, new Map());
    return { ok: true, stint };
  }

  // Removal is always allowed. A safety reason never starts a cooldown.
  remove(fan, creator, day, reason = 'choice') {
    const c = this.clique(fan);
    const stint = c.get(creator);
    if (!stint) return { ok: false, reason: 'not_in_clique' };
    stint.removedDay = day;
    c.delete(creator);
    if (!this.removals.has(fan)) this.removals.set(fan, []);
    this.removals.get(fan).push(day);
    let cooldown = 'none';
    if (!SAFETY_REASONS.has(reason) && this.cfg.cooldownDays > 0) {
      const used = (this.freeSwaps.get(fan) || []).filter((d) => d > day - 30);
      if (used.length < (this.cfg.freeSwapsPer30Days || 0)) {
        if (!this.freeSwaps.has(fan)) this.freeSwaps.set(fan, []);
        this.freeSwaps.get(fan).push(day);
        cooldown = 'free_swap';
      } else {
        if (!this.slotLocks.has(fan)) this.slotLocks.set(fan, []);
        this.slotLocks.get(fan).push(day + this.cfg.cooldownDays);
        cooldown = 'slot_locked';
      }
    }
    return { ok: true, cooldown };
  }

  multiplier(stint) {
    return this.cfg.tiers[stint.tier].multiplier;
  }

  // ------------------------------------------------------------ consumption
  // A qualified consumption reported by the server's own qualification check
  // (visible active view or unique qualified playback). Returns the award or
  // the reason there is none. Idempotent: a replayed event id, or a second
  // qualification of the same post by the same member, never awards again.
  consume(fan, postId, day, eventId) {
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
    if (day < post.day) return reject('before_publication');
    const stint = this.clique(fan).get(post.creator);
    if (!stint) return reject('not_in_clique');
    if (day - post.day > this.cfg.eligibilityDays) return reject('outside_window');
    if (this.cfg.requirePublishedAfterJoin && post.day < stint.addedDay) return reject('published_before_join');
    const key = `${fan}|${postId}`;
    if (this.decided.has(key)) return reject('already_counted');
    this.decided.add(key);
    // Counts toward consistency whether or not a cap stops the award.
    this.consumedByStint.get(stint.id).set(postId, day);

    const caps = this.cfg.caps || {};
    const week = Math.floor(day / 7);
    const pd = `${stint.id}|${day}`;
    const pw = `${stint.id}|${week}`;
    if (caps.pairPerDay && (this.pairDay.get(pd) || 0) >= caps.pairPerDay) return reject('pair_daily_cap');
    if (caps.pairPerWeek && (this.pairWeek.get(pw) || 0) >= caps.pairPerWeek) return reject('pair_weekly_cap');
    const multiplier = this.multiplier(stint);
    const cp = Math.round(this.cfg.base * multiplier);
    const md = `${fan}|${day}`;
    if (caps.memberPerDay && (this.dayCp.get(md) || 0) + cp > caps.memberPerDay) return reject('member_daily_cap');
    const mw = `${fan}|w${week}`;
    if (caps.memberPerWeek && (this.dayCp.get(mw) || 0) + cp > caps.memberPerWeek) return reject('member_weekly_cap');

    this.pairDay.set(pd, (this.pairDay.get(pd) || 0) + 1);
    this.pairWeek.set(pw, (this.pairWeek.get(pw) || 0) + 1);
    this.dayCp.set(md, (this.dayCp.get(md) || 0) + cp);
    this.dayCp.set(mw, (this.dayCp.get(mw) || 0) + cp);
    const entry = { fan, creator: post.creator, post: postId, day, cp, multiplier, stint: stint.id };
    this.ledger.push(entry);
    return { awarded: true, entry };
  }

  // ------------------------------------------------------------ consistency
  // Called at the end of week w (after day 7w+6). It judges week w - lag, so
  // every post of the judged week has had its full eligibility window.
  endOfWeek(w) {
    const judged = w - (this.cfg.evaluationLagWeeks ?? 1);
    if (judged < 0) return;
    const start = judged * 7;
    const end = start + 6;
    for (const c of this.cliques.values()) {
      for (const stint of c.values()) {
        if (stint.addedDay > start) {
          stint.history.push({ week: judged, result: 'neutral_new' });
          continue; // not in the Clique for the whole judged week
        }
        const postsOf = (week) =>
          (this.postsByCreatorWeek.get(`${stint.creator}|${week}`) || []).filter(
            (p) => !this.cfg.requirePublishedAfterJoin || this.posts.get(p).day >= stint.addedDay,
          );
        const posts = postsOf(judged);
        const seen = this.consumedByStint.get(stint.id);
        const consumed = posts.filter((p) => seen.has(p)).length;
        let result;
        let rollingShare = null;
        if (this.cfg.consistency.mode === 'raw') {
          result = consumed >= this.cfg.consistency.minPerWeek ? 'qualified' : 'missed';
        } else if (posts.length === 0) {
          result = 'neutral_no_posts';
        } else {
          // Share of the creator's new posts consumed. Two ways to pool:
          //   windowPosts: the judged week's posts, extended back week by week until at
          //     least `windowPosts` posts are included (at most `maxWeeks` weeks). A busy
          //     creator is judged on this week alone; a weekly creator on their last few
          //     posts. Recommended: it reacts at once to an absence and to a return.
          //   rollingWeeks: a fixed number of weeks (kept for comparison; it hides an
          //     absence for weeks and then keeps penalizing a member who has come back).
          const c = this.cfg.consistency;
          let total = 0;
          let hit = 0;
          const add = (wk) => {
            const ps = postsOf(wk).filter((p) => this.posts.get(p).day >= stint.addedDay);
            total += ps.length;
            hit += ps.filter((p) => seen.has(p)).length;
          };
          if (c.windowPosts) {
            for (let wk = judged; wk >= 0 && wk > judged - (c.maxWeeks || 6); wk--) {
              add(wk);
              if (total >= c.windowPosts) break;
            }
          } else {
            const rolling = c.rollingWeeks || 1;
            for (let wk = Math.max(0, judged - rolling + 1); wk <= judged; wk++) add(wk);
          }
          rollingShare = hit / total;
          result = rollingShare >= this.cfg.consistency.coverage ? 'qualified' : 'missed';
        }
        this.apply(stint, judged, result, { posts: posts.length, consumed, rollingShare, end });
      }
    }
  }

  apply(stint, week, result, detail) {
    const g = this.cfg.grace;
    if (result === 'qualified') {
      stint.credit += 1;
    } else if (result === 'missed') {
      if (g.mode === 'reset') {
        stint.credit = 0;
      } else {
        const recentMisses = stint.history.filter((h) => h.result === 'missed' && h.week > week - g.windowWeeks).length;
        if (recentMisses >= g.allowedMisses) stint.credit = Math.max(0, stint.credit - g.decayCredit);
      }
    }
    stint.history.push({ week, result, ...detail });
    let tier = 0;
    this.cfg.tiers.forEach((t, i) => {
      if (stint.credit >= t.weeks) tier = i;
    });
    stint.tier = tier;
  }

  rejectionCounts() {
    return Object.fromEntries([...this.rejections.entries()].sort());
  }
}
