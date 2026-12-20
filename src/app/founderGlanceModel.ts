/**
 * SP-PRODUCT-005H dashboard glance (app_founder_glance, migration 20270130300000_sp005_dashboard_glance.sql), as the
 * app reads it. Founder only; aggregates only (counts, sums and shares, never a member). Four verdicts (growing,
 * healthy, economically sustainable, needs attention) and the figures the founder dashboard lacked, for genuine
 * members only (founder, tester, test, sample and excluded accounts left out). Connection Points are simulated (never redeemable); the only money is the simulated reward pool.
 * The verdict thresholds come with the answer: proposals for the founder to confirm.
 */

export type GlanceStatus = 'on_track' | 'watch' | 'act'
/** Where an item or verdict points: a section of the glance overview (fi-section-<id>). */
export const GLANCE_SECTIONS = ['acquisition', 'active', 'engagement', 'points', 'cliques', 'signals', 'waitlist'] as const
export type GlanceSection = (typeof GLANCE_SECTIONS)[number]

export type Verdict = {
  status: GlanceStatus
  metric: string
  /** The verdict's number this period; null when it cannot be computed (no base). */
  value: number | null
  /** The same number for the previous period of the same length; null when unknown. */
  previous: number | null
  reason: string
  section: GlanceSection | null
}
export type AttentionItem = { key: string; status: GlanceStatus; section: GlanceSection | null; text: string }
export type Glance = {
  growing: Verdict
  healthy: Verdict
  sustainable: Verdict
  attention: Verdict & { total: number; items: AttentionItem[] }
  thresholds: Record<string, number | null>
}

export type Population = {
  accounts: number
  acquisition: {
    signupsPeriod: number
    signupsPrevious: number
    verifiedPeriod: number
    byRoute: { invitation: number; referral: number; other: number }
    series: Array<{ start: string; signups: number }>
  }
  activation: { windowDays: number; newPeriod: number; activatedPeriod: number; newPrevious: number; activatedPrevious: number; stillInWindow: number }
  activity: {
    activePeriod: number
    activePrevious: number
    retained: number
    activeBeforePrevious: number
    retainedPrevious: number
    weeklyActive: number
    monthlyActive: number
    series: Array<{ start: string; active: number }>
  }
  engagement: {
    creatorsPeriod: number
    creatorsPrevious: number
    supportersPeriod: number
    supportersPrevious: number
    bothPeriod: number
    postsPeriod: number
    postsPrevious: number
    reactionsPeriod: number
    commentsPeriod: number
    likesPeriod: number
    qualifiedEngagementsPeriod: number
    qualifiedEngagementsPrevious: number
  }
  points: {
    issuedPeriod: number
    issuedPrevious: number
    issuedAllTime: number
    pendingNow: number
    membersEarning: number
    bySide: { supporter: number; creator: number; other: number }
    series: Array<{ start: string; points: number }>
    top10Share: number | null
    poolPeriodCents: number
    valuePer1000CpCents: number | null
    qualification: { threshold: number; members: number; reached: number; halfway: number; started: number; none: number; medianBalance: number | null }
  }
  cliques: {
    membershipsNow: number
    membershipsAtStart: number
    creatorsWithClique: number
    membersInCliques: number
    joinedPeriod: number
    joinedPrevious: number
    leftPeriod: number
    leftPrevious: number
    engagedPeriod: number
    byAge: Array<{ fromDays: number; toDays: number | null; memberships: number }>
    byMultiplier: Record<string, number>
  }
  referrals: {
    joinedPeriod: number
    joinedPrevious: number
    verifiedPeriod: number
    activatedPeriod: number
    referrersPeriod: number
    topReferrerShare: number | null
    pointsPeriod: number
    pending: number
    reversedPeriod: number
    lockstepFlagsPeriod: number
    escalationsPeriod: number
  }
  signals: {
    flagsPeriod: number
    flagsPrevious: number
    flagsByKind: Record<string, number>
    alertsPeriod: number
    alertsPrevious: number
    alertsByKind: Record<string, number>
    clusterFlagsOpen: number
    openHolds: number
    overdueHolds: number
    ceilingRefusalsPeriod: number
  }
  waitlist: {
    applications: {
      total: number
      period: number
      previous: number
      byDecision: Record<string, number>
      byParticipation: Record<string, number>
      waiting: number
      waitingDays: number
      expiringSoon: number
      expiringDays: number
      withdrawnPeriod: number
    }
    waves: { draftMembers: number; confirmedMembers: number; confirmedWaves: number }
    invitations: {
      sentPeriod: number
      sentPrevious: number
      acceptedPeriod: number
      acceptedPrevious: number
      pending: number
      waiting: number
      waitingDays: number
      expired: number
      deliveryFailedPeriod: number
      acceptanceRate: number | null
    }
  }
  glance: Glance
}

export interface FounderGlance {
  label: string
  days: number
  generatedAt: string
  limits: {
    platformFloor: number | null
    platformMultiple: number | null
    baselineDays: number | null
    creatorAlertFloor: number | null
    todayEngagements: number
    todayLimit: number | null
    peakDay: string | null
    peakEngagements: number
    peakLimit: number | null
    peakShare: number | null
    creatorAlertsPeriod: number
    ceilingRefusalsPeriod: number
  }
  genuine: Population
}

type Row = Record<string, unknown>
const o = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
const n = (v: unknown) => {
  const x = Number(v ?? 0)
  return Number.isFinite(x) ? x : 0
}
const nOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const counts = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries(o(v)).map(([k, x]) => [k, n(x)]))
const list = (v: unknown): Row[] => (Array.isArray(v) ? v.map(o) : [])
const status = (v: unknown): GlanceStatus => (v === 'on_track' || v === 'act' ? v : 'watch')
const section = (v: unknown): GlanceSection | null => ((GLANCE_SECTIONS as readonly unknown[]).includes(v) ? (v as GlanceSection) : null)

function verdict(v: unknown): Verdict {
  const x = o(v)
  return { status: status(x.status), metric: String(x.metric ?? ''), value: nOrNull(x.value), previous: nOrNull(x.previous), reason: String(x.reason ?? ''), section: section(x.section) }
}

export function toGlance(v: unknown): Glance {
  const g = o(v)
  const at = o(g.attention)
  return {
    growing: verdict(g.growing),
    healthy: verdict(g.healthy),
    sustainable: verdict(g.sustainable),
    attention: {
      ...verdict(at),
      total: n(at.total),
      items: list(at.items)
        .slice(0, 3)
        .map((i) => ({ key: String(i.key ?? ''), status: status(i.status), section: section(i.section), text: String(i.text ?? '') })),
    },
    thresholds: Object.fromEntries(Object.entries(o(g.thresholds)).map(([k, x]) => [k, nOrNull(x)])),
  }
}

export function toPopulation(v: unknown): Population {
  const p = o(v)
  const aq = o(p.acquisition)
  const route = o(aq.by_route)
  const av = o(p.activation)
  const ac = o(p.activity)
  const en = o(p.engagement)
  const pt = o(p.points)
  const side = o(pt.by_side)
  const qu = o(pt.qualification)
  const cl = o(p.cliques)
  const rf = o(p.referrals)
  const sg = o(p.signals)
  const wl = o(p.waitlist)
  const ap = o(wl.applications)
  const wv = o(wl.waves)
  const iv = o(wl.invitations)
  return {
    accounts: n(p.accounts),
    acquisition: {
      signupsPeriod: n(aq.signups_period),
      signupsPrevious: n(aq.signups_previous),
      verifiedPeriod: n(aq.verified_period),
      byRoute: { invitation: n(route.invitation), referral: n(route.referral), other: n(route.other) },
      series: list(aq.series).map((x) => ({ start: String(x.start ?? ''), signups: n(x.signups) })),
    },
    activation: {
      windowDays: n(av.window_days ?? 7),
      newPeriod: n(av.new_period),
      activatedPeriod: n(av.activated_period),
      newPrevious: n(av.new_previous),
      activatedPrevious: n(av.activated_previous),
      stillInWindow: n(av.still_in_window),
    },
    activity: {
      activePeriod: n(ac.active_period),
      activePrevious: n(ac.active_previous),
      retained: n(ac.retained),
      activeBeforePrevious: n(ac.active_before_previous),
      retainedPrevious: n(ac.retained_previous),
      weeklyActive: n(ac.weekly_active),
      monthlyActive: n(ac.monthly_active),
      series: list(ac.series).map((x) => ({ start: String(x.start ?? ''), active: n(x.active) })),
    },
    engagement: {
      creatorsPeriod: n(en.creators_period),
      creatorsPrevious: n(en.creators_previous),
      supportersPeriod: n(en.supporters_period),
      supportersPrevious: n(en.supporters_previous),
      bothPeriod: n(en.both_period),
      postsPeriod: n(en.posts_period),
      postsPrevious: n(en.posts_previous),
      reactionsPeriod: n(en.reactions_period),
      commentsPeriod: n(en.comments_period),
      likesPeriod: n(en.likes_period),
      qualifiedEngagementsPeriod: n(en.qualified_engagements_period),
      qualifiedEngagementsPrevious: n(en.qualified_engagements_previous),
    },
    points: {
      issuedPeriod: n(pt.issued_period),
      issuedPrevious: n(pt.issued_previous),
      issuedAllTime: n(pt.issued_all_time),
      pendingNow: n(pt.pending_now),
      membersEarning: n(pt.members_earning),
      bySide: { supporter: n(side.supporter), creator: n(side.creator), other: n(side.other) },
      series: list(pt.series).map((x) => ({ start: String(x.start ?? ''), points: n(x.points) })),
      top10Share: nOrNull(pt.top10_share),
      poolPeriodCents: n(pt.pool_period_cents),
      valuePer1000CpCents: nOrNull(pt.value_per_1000_cp_cents),
      qualification: {
        threshold: n(qu.threshold),
        members: n(qu.members),
        reached: n(qu.reached),
        halfway: n(qu.halfway),
        started: n(qu.started),
        none: n(qu.none),
        medianBalance: nOrNull(qu.median_balance),
      },
    },
    cliques: {
      membershipsNow: n(cl.memberships_now),
      membershipsAtStart: n(cl.memberships_at_start),
      creatorsWithClique: n(cl.creators_with_clique),
      membersInCliques: n(cl.members_in_cliques),
      joinedPeriod: n(cl.joined_period),
      joinedPrevious: n(cl.joined_previous),
      leftPeriod: n(cl.left_period),
      leftPrevious: n(cl.left_previous),
      engagedPeriod: n(cl.engaged_period),
      byAge: list(cl.by_age).map((x) => ({ fromDays: n(x.from_days), toDays: nOrNull(x.to_days), memberships: n(x.memberships) })),
      byMultiplier: counts(cl.by_multiplier),
    },
    referrals: {
      joinedPeriod: n(rf.joined_period),
      joinedPrevious: n(rf.joined_previous),
      verifiedPeriod: n(rf.verified_period),
      activatedPeriod: n(rf.activated_period),
      referrersPeriod: n(rf.referrers_period),
      topReferrerShare: nOrNull(rf.top_referrer_share),
      pointsPeriod: n(rf.points_period),
      pending: n(rf.pending),
      reversedPeriod: n(rf.reversed_period),
      lockstepFlagsPeriod: n(rf.lockstep_flags_period),
      escalationsPeriod: n(rf.escalations_period),
    },
    signals: {
      flagsPeriod: n(sg.flags_period),
      flagsPrevious: n(sg.flags_previous),
      flagsByKind: counts(sg.flags_by_kind),
      alertsPeriod: n(sg.alerts_period),
      alertsPrevious: n(sg.alerts_previous),
      alertsByKind: counts(sg.alerts_by_kind),
      clusterFlagsOpen: n(sg.cluster_flags_open),
      openHolds: n(sg.open_holds),
      overdueHolds: n(sg.overdue_holds),
      ceilingRefusalsPeriod: n(sg.ceiling_refusals_period),
    },
    waitlist: {
      applications: {
        total: n(ap.total),
        period: n(ap.period),
        previous: n(ap.previous),
        byDecision: counts(ap.by_decision),
        byParticipation: counts(ap.by_participation),
        waiting: n(ap.waiting),
        waitingDays: n(ap.waiting_days ?? 14),
        expiringSoon: n(ap.expiring_soon),
        expiringDays: n(ap.expiring_days ?? 7),
        withdrawnPeriod: n(ap.withdrawn_period),
      },
      waves: { draftMembers: n(wv.draft_members), confirmedMembers: n(wv.confirmed_members), confirmedWaves: n(wv.confirmed_waves) },
      invitations: {
        sentPeriod: n(iv.sent_period),
        sentPrevious: n(iv.sent_previous),
        acceptedPeriod: n(iv.accepted_period),
        acceptedPrevious: n(iv.accepted_previous),
        pending: n(iv.pending),
        waiting: n(iv.waiting),
        waitingDays: n(iv.waiting_days ?? 7),
        expired: n(iv.expired),
        deliveryFailedPeriod: n(iv.delivery_failed_period),
        acceptanceRate: nOrNull(iv.acceptance_rate),
      },
    },
    glance: toGlance(p.glance),
  }
}

/** Maps app_founder_glance's answer. Exported for its tests. */
export function toFounderGlance(r: Row): FounderGlance {
  const l = o(r.limits)
  return {
    label: String(r.label ?? ''),
    days: n(r.days),
    generatedAt: String(r.generated_at ?? ''),
    limits: {
      platformFloor: nOrNull(l.platform_floor),
      platformMultiple: nOrNull(l.platform_multiple),
      baselineDays: nOrNull(l.baseline_days),
      creatorAlertFloor: nOrNull(l.creator_alert_floor),
      todayEngagements: n(l.today_engagements),
      todayLimit: nOrNull(l.today_limit),
      peakDay: typeof l.peak_day === 'string' ? l.peak_day : null,
      peakEngagements: n(l.peak_engagements),
      peakLimit: nOrNull(l.peak_limit),
      peakShare: nOrNull(l.peak_share),
      creatorAlertsPeriod: n(l.creator_alerts_period),
      ceilingRefusalsPeriod: n(l.ceiling_refusals_period),
    },
    genuine: toPopulation(r.genuine),
  }
}

/** A share of a base (0 to 1), or null with no base. */
export const share = (part: number, base: number): number | null => (base > 0 ? part / base : null)

/**
 * The change from the previous period, as a ratio (0.2 is up 20%); null when there is no previous figure, or it was
 * zero (a change from nothing has no percentage). For a verdict whose number is already a share (retention), the
 * difference in points is used instead (see trendText).
 */
export function change(value: number | null, previous: number | null): number | null {
  if (value === null || previous === null || previous === 0) return null
  return (value - previous) / previous
}
