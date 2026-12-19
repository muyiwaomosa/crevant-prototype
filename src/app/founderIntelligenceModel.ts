/**
 * SP-PRODUCT-005H: the founder intelligence dashboard's answer (app_founder_intelligence, migration
 * 20270129600000_sp005_founder_intelligence.sql), as the app reads it. Founder only; aggregates only (counts, sums and
 * shares, never a member). Each source is labelled: `live` is the engine in force (the pilot's actual Connection
 * Points, simulated and never redeemable), `liveShares` the creator side recorded only while live_points is on, and
 * `shadow` the earlier v3.1 simulation (superseded by the revised economy of Dec 18, 2026). `economy` reads the pilot
 * against the revised model (qualified engagements, points by side against the 50/50 split); its multiplier figures are
 * null until the revised engine lands, never derived from the superseded levels. Exposure is the revised model's
 * simulated pool (CA$3 per 1,000 qualified engagements), founder only. Amounts may be fractional: never assume whole
 * points.
 */

export const INTELLIGENCE_PERIODS = [7, 28, 90, 365] as const
export type IntelligencePeriod = (typeof INTELLIGENCE_PERIODS)[number]
export const INTELLIGENCE_GROUPS = ['genuine', 'founder', 'test', 'sample', 'other'] as const
export type IntelligenceGroup = (typeof INTELLIGENCE_GROUPS)[number]

/** Top 1% and 10% shares (0 to 1) and the Gini coefficient; null when nobody earned. */
export type Concentration = { members: number; points: number; top1Share: number | null; top10Share: number | null; gini: number | null }
/** One relationship multiplier (1, 1.5, 2, 2.5, 3.75) with the number of awards at it, once the revised engine lands. */
export type MultiplierCount = { multiplier: number; count: number }

export interface FounderIntelligence {
  label: string
  days: number
  since: string
  generatedAt: string
  sources: { livePointsOn: boolean; liveShares: number; shadowEngineOn: boolean; shadowConfig: string; shadowLastRun: string | null; shadowEntries: number }
  groups: Record<IntelligenceGroup, { accounts: number; pointsPeriod: number }>
  economy: {
    model: string
    /**
     * The engine the award path selects ('revised' or 'weekly_superseded', since 20270130200000; 'pending' before).
     * averageMultiplier and multiplierDistribution are null while the revised engine has recorded no award.
     */
    engine: string
    /** Whether the revised engine is in force (live_points on and revised selected; 20270130200000). */
    engineInForce: boolean
    qualifiedEngagementsPeriod: number
    qualifiedEngagementsAllTime: number
    engagementsSeries: Array<{ start: string; engagements: number }>
    pointsBySide: { supporter: number; creator: number; other: number }
    targetCreatorShare: number
    creatorShare: number | null
    pointsPerEngagement: number | null
    averageMultiplier: number | null
    multiplierDistribution: MultiplierCount[] | null
    pending: string[]
  }
  issuance: {
    confirmedAllTime: number
    confirmedPeriod: number
    membersPeriod: number
    pendingNow: number
    reversedPeriod: number
    bucket: 'day' | 'week' | 'month'
    series: Array<{ start: string; points: number; cumulative: number }>
  }
  allocations: {
    live: { bySource: Record<string, number>; audienceMembers: number; creatorMembers: number; bothMembers: number }
    shadow: { byKind: Record<string, number>; audienceMembers: number; creatorMembers: number }
  }
  reactions: {
    live: { awards: number; authorPoints: number; originalPoints: number; withheldPoints: number; byAttribution: Record<string, number>; withheldByReason: Record<string, number> }
    shadow: { originalEntries: number; originalPoints: number; authorEntries: number; authorPoints: number }
  }
  qualification: {
    threshold: number
    provisional: boolean
    members: number
    reached: number
    medianBalance: number | null
    bands: Array<{ from: number; to: number | null; members: number }>
    candidates: Array<{ threshold: number; reached: number }>
    preferredCandidate: number | null
    shadowQualified: number
  }
  connections: {
    weeks: Array<{ start: string; consumers: number; creators: number; connections: number }>
    consumersPeriod: number
    creatorsPeriod: number
    connectionsPeriod: number
  }
  retention: { activePrevious: number; retained: number; activePeriod: number; multipliers: MultiplierCount[] | null; multipliersPending: boolean }
  concentration: Record<'all' | 'audience' | 'creator' | 'balances' | 'shadowAudience' | 'shadowCreator', Concentration>
  integrity: {
    awards: { issued: number; pendingReview: number; notAwarded: number }
    notAwardedByReason: Record<string, number>
    holdReasons: Record<string, number>
    openHolds: number
    openRingHolds: number
    overdueHolds: number
    openHoldsByGroup: Record<IntelligenceGroup, number>
    decisions: { released: number; declined: number; reversed: number; restored: number; byFounder: number; automatic: number }
    flags: Record<string, number>
    signalsOpened: number
    signalsOpen: number
    findingsConfirmed: number
    accountHoldsOpen: number
    legacyHoldsOpen: number
  }
  referrals: {
    joined: number
    verified: number
    referrers: number
    joinedOtherReferrers: number
    awarded: number
    points: number
    pending: number
    reversed: number
    pointsValues: Record<string, number>
    rulePoints: number
    shadowReferralPoints: number
  }
  exposure: {
    poolCentsPer1000Engagements: number
    qualifiedEngagementsPeriod: number
    qualifiedEngagementsAllTime: number
    poolPeriodCents: number
    poolAllTimeCents: number
    pointsPeriod: number
    pointsAllTime: number
    effectiveCentsPer1000CpPeriod: number | null
    effectiveCentsPer1000CpAllTime: number | null
    outstandingPoints: number
    overThresholdPoints: number
    shadowOutstandingPoints: number
  }
}

type Row = Record<string, unknown>
const o = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})
const n = (v: unknown) => {
  const x = Number(v ?? 0)
  return Number.isFinite(x) ? x : 0
}
const nOrNull = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))
const counts = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries(o(v)).map(([k, x]) => [k, n(x)]))
const list = (v: unknown): Row[] => (Array.isArray(v) ? v.map(o) : [])
const byGroup = <T>(v: unknown, f: (x: unknown) => T): Record<IntelligenceGroup, T> =>
  Object.fromEntries(INTELLIGENCE_GROUPS.map((g) => [g, f(o(v)[g])])) as Record<IntelligenceGroup, T>
const conc = (v: unknown): Concentration => {
  const c = o(v)
  return { members: n(c.members), points: n(c.points), top1Share: nOrNull(c.top1_share), top10Share: nOrNull(c.top10_share), gini: nOrNull(c.gini) }
}
const multipliers = (v: unknown): MultiplierCount[] | null => (Array.isArray(v) ? list(v).map((m) => ({ multiplier: n(m.multiplier), count: n(m.count) })) : null)

/** Maps app_founder_intelligence's answer. Exported for its tests. */
export function toFounderIntelligence(r: Row): FounderIntelligence {
  const s = o(r.sources)
  const ec = o(r.economy)
  const side = o(ec.points_by_side)
  const i = o(r.issuance)
  const al = o(o(r.allocations).live)
  const as = o(o(r.allocations).shadow)
  const rl = o(o(r.reactions).live)
  const rsh = o(o(r.reactions).shadow)
  const q = o(r.qualification)
  const c = o(r.connections)
  const ret = o(r.retention)
  const cn = o(r.concentration)
  const ig = o(r.integrity)
  const aw = o(ig.awards)
  const dc = o(ig.decisions)
  const rf = o(r.referrals)
  const ex = o(r.exposure)
  const bucket = i.bucket === 'week' || i.bucket === 'month' ? i.bucket : 'day'
  return {
    label: String(r.label ?? ''),
    days: n(r.days),
    since: String(r.since ?? ''),
    generatedAt: String(r.generated_at ?? ''),
    sources: {
      livePointsOn: s.live_points_on === true,
      liveShares: n(s.live_shares),
      shadowEngineOn: s.shadow_engine_on === true,
      shadowConfig: String(s.shadow_config ?? ''),
      shadowLastRun: typeof s.shadow_last_run === 'string' ? s.shadow_last_run : null,
      shadowEntries: n(s.shadow_entries),
    },
    groups: byGroup(r.groups, (x) => ({ accounts: n(o(x).accounts), pointsPeriod: n(o(x).points_period) })),
    economy: {
      model: String(ec.model ?? ''),
      engine: typeof ec.engine === 'string' ? ec.engine : 'pending',
      engineInForce: ec.engine_in_force === true,
      qualifiedEngagementsPeriod: n(ec.qualified_engagements_period),
      qualifiedEngagementsAllTime: n(ec.qualified_engagements_all_time),
      engagementsSeries: list(ec.engagements_series).map((x) => ({ start: String(x.start ?? ''), engagements: n(x.engagements) })),
      pointsBySide: { supporter: n(side.supporter), creator: n(side.creator), other: n(side.other) },
      targetCreatorShare: n(ec.target_creator_share ?? 0.5),
      creatorShare: nOrNull(ec.creator_share),
      pointsPerEngagement: nOrNull(ec.points_per_engagement),
      averageMultiplier: nOrNull(ec.average_multiplier),
      multiplierDistribution: multipliers(ec.multiplier_distribution),
      pending: Array.isArray(ec.pending) ? ec.pending.map(String) : [],
    },
    issuance: {
      confirmedAllTime: n(i.confirmed_all_time),
      confirmedPeriod: n(i.confirmed_period),
      membersPeriod: n(i.members_period),
      pendingNow: n(i.pending_now),
      reversedPeriod: n(i.reversed_period),
      bucket,
      series: list(i.series).map((x) => ({ start: String(x.start ?? ''), points: n(x.points), cumulative: n(x.cumulative) })),
    },
    allocations: {
      live: { bySource: counts(al.by_source), audienceMembers: n(al.audience_members), creatorMembers: n(al.creator_members), bothMembers: n(al.both_members) },
      shadow: { byKind: counts(as.by_kind), audienceMembers: n(as.audience_members), creatorMembers: n(as.creator_members) },
    },
    reactions: {
      live: {
        awards: n(rl.awards),
        authorPoints: n(rl.author_points),
        originalPoints: n(rl.original_points),
        withheldPoints: n(rl.withheld_points),
        byAttribution: counts(rl.by_attribution),
        withheldByReason: counts(rl.withheld_by_reason),
      },
      shadow: { originalEntries: n(rsh.original_entries), originalPoints: n(rsh.original_points), authorEntries: n(rsh.author_entries), authorPoints: n(rsh.author_points) },
    },
    qualification: {
      threshold: n(q.threshold),
      provisional: q.provisional !== false,
      members: n(q.members),
      reached: n(q.reached),
      medianBalance: nOrNull(q.median_balance),
      bands: list(q.bands).map((b) => ({ from: n(b.from), to: nOrNull(b.to), members: n(b.members) })),
      candidates: list(q.candidates).map((c) => ({ threshold: n(c.threshold), reached: n(c.reached) })),
      preferredCandidate: nOrNull(q.preferred_candidate),
      shadowQualified: n(q.shadow_qualified),
    },
    connections: {
      weeks: list(c.weeks).map((w) => ({ start: String(w.start ?? ''), consumers: n(w.consumers), creators: n(w.creators), connections: n(w.connections) })),
      consumersPeriod: n(c.consumers_period),
      creatorsPeriod: n(c.creators_period),
      connectionsPeriod: n(c.connections_period),
    },
    retention: {
      activePrevious: n(ret.active_previous),
      retained: n(ret.retained),
      activePeriod: n(ret.active_period),
      multipliers: multipliers(ret.multipliers),
      multipliersPending: ret.multipliers_pending !== false,
    },
    concentration: {
      all: conc(cn.all),
      audience: conc(cn.audience),
      creator: conc(cn.creator),
      balances: conc(cn.balances),
      shadowAudience: conc(cn.shadow_audience),
      shadowCreator: conc(cn.shadow_creator),
    },
    integrity: {
      awards: { issued: n(aw.issued), pendingReview: n(aw.pending_review), notAwarded: n(aw.not_awarded) },
      notAwardedByReason: counts(ig.not_awarded_by_reason),
      holdReasons: counts(ig.hold_reasons),
      openHolds: n(ig.open_holds),
      openRingHolds: n(ig.open_ring_holds),
      overdueHolds: n(ig.overdue_holds),
      openHoldsByGroup: byGroup(ig.open_holds_by_group, n),
      decisions: { released: n(dc.released), declined: n(dc.declined), reversed: n(dc.reversed), restored: n(dc.restored), byFounder: n(dc.by_founder), automatic: n(dc.automatic) },
      flags: counts(ig.flags),
      signalsOpened: n(ig.signals_opened),
      signalsOpen: n(ig.signals_open),
      findingsConfirmed: n(ig.findings_confirmed),
      accountHoldsOpen: n(ig.account_holds_open),
      legacyHoldsOpen: n(ig.legacy_holds_open),
    },
    referrals: {
      joined: n(rf.joined),
      verified: n(rf.verified),
      referrers: n(rf.referrers),
      joinedOtherReferrers: n(rf.joined_other_referrers),
      awarded: n(rf.awarded),
      points: n(rf.points),
      pending: n(rf.pending),
      reversed: n(rf.reversed),
      pointsValues: counts(rf.points_values),
      rulePoints: n(rf.rule_points ?? 10),
      shadowReferralPoints: n(rf.shadow_referral_points),
    },
    exposure: {
      poolCentsPer1000Engagements: n(ex.pool_cents_per_1000_engagements),
      qualifiedEngagementsPeriod: n(ex.qualified_engagements_period),
      qualifiedEngagementsAllTime: n(ex.qualified_engagements_all_time),
      poolPeriodCents: n(ex.pool_period_cents),
      poolAllTimeCents: n(ex.pool_all_time_cents),
      pointsPeriod: n(ex.points_period),
      pointsAllTime: n(ex.points_all_time),
      effectiveCentsPer1000CpPeriod: nOrNull(ex.effective_cents_per_1000_cp_period),
      effectiveCentsPer1000CpAllTime: nOrNull(ex.effective_cents_per_1000_cp_all_time),
      outstandingPoints: n(ex.outstanding_points),
      overThresholdPoints: n(ex.over_threshold_points),
      shadowOutstandingPoints: n(ex.shadow_outstanding_points),
    },
  }
}

/** Referral awards this period that are not exactly the rule's 10 CP (an earlier rule version, or a fault). */
export function offRuleReferrals(r: FounderIntelligence['referrals']): number {
  return Object.entries(r.pointsValues).reduce((t, [p, c]) => (Number(p) === r.rulePoints ? t : t + c), 0)
}
