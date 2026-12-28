// SP-PRODUCT-005H dashboard glance: an app_founder_glance answer (20270130300000) for the client tests. Aggregates only.

const population = (over: Record<string, unknown> = {}) => ({
  accounts: 40,
  acquisition: { signups_period: 12, signups_previous: 10, verified_period: 11, by_route: { invitation: 5, referral: 6, other: 1 },
                 series: [{ start: '2026-12-17', signups: 4 }, { start: '2026-12-18', signups: 8 }] },
  activation: { window_days: 7, new_period: 12, activated_period: 9, new_previous: 10, activated_previous: 6, still_in_window: 2 },
  activity: { active_period: 30, active_previous: 25, retained: 15, active_before_previous: 20, retained_previous: 9, weekly_active: 18, monthly_active: 30,
              series: [{ start: '2026-12-17', active: 14 }, { start: '2026-12-18', active: 18 }] },
  engagement: { creators_period: 8, creators_previous: 6, supporters_period: 26, supporters_previous: 22, both_period: 5, posts_period: 40, posts_previous: 31,
                reactions_period: 12, comments_period: 50, likes_period: 140, qualified_engagements_period: 310, qualified_engagements_previous: 250 },
  points: { simulated: true, issued_period: 620.5, issued_previous: 500, issued_all_time: 2400.125, pending_now: 6, members_earning: 28,
            by_side: { supporter: 310.25, creator: 310.25, other: 0 }, series: [{ start: '2026-12-17', points: 300 }, { start: '2026-12-18', points: 320.5 }],
            top10_share: 0.31, pool_cents_per_1000_engagements: 300, pool_period_cents: 93, value_per_1000_cp_cents: 149.88,
            qualification: { threshold: 2500, members: 40, reached: 2, halfway: 6, started: 26, none: 6, median_balance: 410 } },
  cliques: { memberships_now: 44, memberships_at_start: 38, creators_with_clique: 8, members_in_cliques: 25, joined_period: 9, joined_previous: 7,
             left_period: 3, left_previous: 2, engaged_period: 30,
             by_age: [{ from_days: 0, to_days: 29, memberships: 9 }, { from_days: 30, to_days: 89, memberships: 20 }, { from_days: 90, to_days: 179, memberships: 15 },
                      { from_days: 180, to_days: 364, memberships: 0 }, { from_days: 365, to_days: null, memberships: 0 }],
             by_multiplier: { '1': 20, '1.5': 14, none: 10 } },
  referrals: { joined_period: 6, joined_previous: 4, verified_period: 6, activated_period: 5, referrers_period: 4, top_referrer_share: 0.3333,
               points_period: 60, pending: 0, reversed_period: 0, lockstep_flags_period: 0, escalations_period: 0 },
  signals: { flags_period: 1, flags_previous: 2, flags_by_kind: { pair_concentration: 1 }, alerts_period: 0, alerts_previous: 0, alerts_by_kind: {},
             cluster_flags_open: 0, open_holds: 1, overdue_holds: 0, ceiling_refusals_period: 0, ceiling_refusals_previous: 0 },
  waitlist: { applications: { total: 120, period: 30, previous: 25, by_decision: { pending: 80, approved: 35, declined: 5 },
                              by_participation: { creating: 30, supporting: 60, both: 25, not_given: 5 }, waiting: 4, waiting_days: 14,
                              expiring_soon: 2, expiring_days: 7, withdrawn_period: 1 },
              waves: { draft_members: 10, confirmed_members: 35, confirmed_waves: 2 },
              invitations: { sent_period: 20, sent_previous: 15, accepted_period: 12, accepted_previous: 9, pending: 8, waiting: 3, waiting_days: 7, expired: 2,
                             delivery_failed_period: 0, acceptance_rate: 0.6 } },
  glance: {
    growing: { status: 'on_track', metric: 'signups', value: 12, previous: 10, reason: 'New members up 20% on the previous period.', section: 'acquisition' },
    healthy: { status: 'on_track', metric: 'retention_rate', value: 0.6, previous: 0.45, reason: '60% of last period\'s active members came back; 75% of new members activated.', section: 'active' },
    sustainable: { status: 'on_track', metric: 'simulated_cp_issued', value: 620.5, previous: 500, reason: 'Issuance within limits: busiest day at 31% of the platform ceiling.', section: 'points' },
    attention: { status: 'watch', metric: 'review_signals', value: 1, previous: 2, reason: '2 items need your attention.', total: 2,
                 items: [{ key: 'holds_open', status: 'watch', section: 'signals', text: '1 held awards wait for your decision.' },
                         { key: 'waitlist_waiting', status: 'watch', section: 'waitlist', text: '4 applications have waited over 14 days for your decision.' }] },
    thresholds: { min_base: 5, growth_act_drop: 0.2, retention_on_track: 0.4, retention_act: 0.25, activation_on_track: 0.5, activation_act: 0.3,
                  activation_drop_act: 0.1, exposure_watch: 0.8, exposure_act: 1, concentration_watch: 0.6, top_referrer_watch: 0.5, referral_min_joins: 5,
                  platform_floor: 1000, creator_alert_floor: 20 },
  },
  ...over,
})

const LIMITS = { scope: 'all_accounts', platform_floor: 1000, platform_multiple: 3, baseline_days: 28, creator_alert_floor: 20, creator_alert_multiple: 3,
                 today_engagements: 120, today_limit: 1000, peak_day: '2026-12-18', peak_engagements: 310, peak_limit: 1000, peak_share: 0.31,
                 creator_alerts_period: 0, ceiling_refusals_period: 0 }
const THRESHOLDS = { min_base: 5, growth_act_drop: 0.2, retention_on_track: 0.4, retention_act: 0.25, activation_on_track: 0.5, activation_act: 0.3,
                     activation_drop_act: 0.1, exposure_watch: 0.8, exposure_act: 1, concentration_watch: 0.6, top_referrer_watch: 0.5, referral_min_joins: 5,
                     platform_floor: 1000, creator_alert_floor: 20 }
const row = (genuine: Record<string, unknown>, limits: Record<string, unknown> = LIMITS) => ({
  label: 'Founder only. Aggregates: no member is named. Activity figures count genuine members only; founder, tester, test, sample and excluded accounts are left out. Connection Points are simulated and never redeemable; money figures are research assumptions.',
  days: 28,
  since: '2026-11-21T12:00:00+00:00',
  generated_at: '2026-12-19T12:00:00+00:00',
  time_zone: 'America/Toronto',
  limits,
  genuine,
})

/** Growing: sign-ups, retention and issuance all up, two watch items. */
export const FOUNDER_GLANCE_ROW = row(population())

/** Flat: nothing moved on the previous period and nothing needs attention. */
export const FOUNDER_GLANCE_FLAT_ROW = row(
  population({
    acquisition: { signups_period: 10, signups_previous: 10, verified_period: 10, by_route: { invitation: 5, referral: 5, other: 0 }, series: [] },
    glance: {
      growing: { status: 'on_track', metric: 'signups', value: 10, previous: 10, reason: 'New members level with the previous period.', section: 'acquisition' },
      healthy: { status: 'on_track', metric: 'retention_rate', value: 0.5, previous: 0.5, reason: '50% of last period\'s active members came back; 60% of new members activated.', section: 'active' },
      sustainable: { status: 'on_track', metric: 'simulated_cp_issued', value: 500, previous: 500, reason: 'Issuance within limits: busiest day at 25% of the platform ceiling.', section: 'points' },
      attention: { status: 'on_track', metric: 'review_signals', value: 0, previous: 0, reason: 'Nothing needs your attention.', total: 0, items: [] },
      thresholds: THRESHOLDS,
    },
  }),
)

/** Needs attention: sign-ups fell, retention is low, the busiest day passed the platform ceiling; four items, three shown. */
export const FOUNDER_GLANCE_ATTENTION_ROW = row(
  population({
    acquisition: { signups_period: 2, signups_previous: 14, verified_period: 2, by_route: { invitation: 0, referral: 2, other: 0 }, series: [] },
    glance: {
      growing: { status: 'act', metric: 'signups', value: 2, previous: 14, reason: 'New members fell 86% on the previous period.', section: 'acquisition' },
      healthy: { status: 'act', metric: 'retention_rate', value: 0.2, previous: 0.45, reason: 'Only 20% of last period\'s active members came back.', section: 'active' },
      sustainable: { status: 'act', metric: 'simulated_cp_issued', value: 1875.375, previous: 600, reason: 'The busiest day reached 104% of the platform ceiling.', section: 'points' },
      attention: { status: 'act', metric: 'review_signals', value: 5, previous: 0, reason: '4 items need your attention.', total: 4,
                   items: [{ key: 'signups_drop', status: 'act', section: 'acquisition', text: 'New members fell 86% on the previous period.' },
                           { key: 'exposure_ceiling', status: 'act', section: 'points', text: 'The busiest day reached 104% of the platform ceiling.' },
                           { key: 'referral_suspicious', status: 'act', section: 'signals', text: '2 suspicious referral signals (lockstep joins or escalations).' }] },
      thresholds: THRESHOLDS,
    },
  }),
  { ...LIMITS, peak_engagements: 1040, peak_share: 1.04 },
)
