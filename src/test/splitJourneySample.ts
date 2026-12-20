// Test data for the SP-PRODUCT-005 005D My Split journey, shared by splitJourneyModel.test.ts and splitJourney.test.tsx.
import type { ConnectionLevel, ConnectionProgress } from '../app/api'
import type { LoyaltyAccount } from '../app/connection'

export const LEVELS: ConnectionLevel[] = [
  { level: 6, name: 'Champion', threshold: 25000 },
  { level: 1, name: 'Member', threshold: 0 },
  { level: 2, name: 'Connector', threshold: 100 },
  { level: 3, name: 'Contributor', threshold: 500 },
  { level: 4, name: 'Influencer', threshold: 2500 },
  { level: 5, name: 'Ambassador', threshold: 10000 },
]

export function progress(over: Partial<ConnectionProgress> = {}): ConnectionProgress {
  return {
    score: 1200,
    today: 8,
    level: 3,
    levelName: 'Contributor',
    nextLevel: 4,
    nextName: 'Influencer',
    nextThreshold: 2500,
    remaining: 1300,
    progressPct: 35,
    qualificationTarget: 0,
    cliqueMultiplier: 1,
    levels: LEVELS,
    thisMonth: 40,
    dailyLimit: 0,
    meetsQualificationTarget: false,
    unifiedEconomy: false,
    unsettled: 0,
    settled: 0,
    onHold: 0,
    qualified: false,
    qualificationState: null,
    eligibilityPaused: false,
    settledLockedCents: 0,
    settledUnlockedCents: 0,
    onHoldCents: 0,
    ...over,
  }
}

export function loyaltyAccount(over: Partial<LoyaltyAccount> = {}): LoyaltyAccount {
  return { balance: 900, pending: 0, earningStatus: 'earning', earningStatusExplanation: '', today: 4, activity: [], lifetime: null, periodEligible: null, simulatedEarningsCents: null, basePoints: 4, ...over }
}

