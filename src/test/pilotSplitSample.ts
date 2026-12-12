// Test data: an app_my_pilot_split answer (SP-PRODUCT-003 v3.1 Package F), shared by api.pkgf.test.ts and packageF.test.tsx.
export const PILOT_POST = '11111111-1111-4111-8111-111111111111'
export const PILOT_SAMPLE = {
  config_version: 'pilot-v3.1',
  points: { lifetime: 1216, available: 916, pending: 6, simulated_redeemed: 300 },
  progress: { target: 2500, available: 916, remaining: 1584 },
  qualification: {
    checks: { points: false, verified: true, policies: true, account_age: true, active_days: false, good_standing: true },
    eligible: false,
    qualified: false,
    active_days: 3,
    required_active_days: 8,
    window_days: 30,
    account_age_days: 30,
    min_points: 2500,
  },
  levels: [
    { level: 1, name: 'New', from_week: 1, points: 4 },
    { level: 2, name: 'Growing', from_week: 2, points: 6 },
    { level: 3, name: 'Regular', from_week: 4, points: 8 },
    { level: 4, name: 'Loyal', from_week: 8, points: 10 },
    { level: 5, name: 'Champion', from_week: 12, points: 15 },
  ],
  relationships: [
    { creator: { id: 'a1', username: 'ana', display_name: 'Ana Ruiz' }, level: 2, level_name: 'Growing', points_per_read: 6, weeks: 3, next_level_name: 'Regular', next_points_per_read: 8, weeks_to_next: 1 },
    { creator: { id: 'c1', username: 'cam', display_name: 'Cam Lee' }, level: 5, level_name: 'Champion', points_per_read: 15, weeks: 14, next_level_name: null, next_points_per_read: null, weeks_to_next: null },
    { creator: null, level: 1, level_name: 'New' },
  ],
  readers_by_level: [{ level: 2, name: 'Growing', readers: 1 }],
  posts: [
    { post_id: PILOT_POST, excerpt: 'Bread from scratch', created_at: '2026-12-01T10:00:00Z', points: 10, reads: 1, reaction_points: 4 },
    { post_id: 'not-a-uuid', excerpt: 'x', points: 1 },
  ],
  milestones: [
    { points: 100, name: 'Getting Started', reached: true },
    { points: 1000, name: 'Active Contributor', reached: true },
    { points: 2500, name: 'Unlock Your Split', reached: false },
  ],
}
