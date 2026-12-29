// TEST ONLY (never deployed): the v8 My Split + Champions screenshots under ?sp=premium. Sample Community Champions
// boards (Weekly, Monthly, All-time, My Clique and the two categories) for sample names only, with other members' points
// rounded to the nearest 10 as the server sends them and the member's own exact; champions_periods on.
//   &champs=empty   every board empty (the "warming up" state)
//   &champs=off     no boards (the page's "isn't available" state)
//   &champs=initials  no member ids or interests (members shown under the earlier wording: initials only)
//   &prod=1         member Production's switches: champions_periods and live_points off (today's board, app_champions)
// By default most rows carry a member id (their public photo through avatarLinks) and an interest, as the board sends
// them for members who opted in under the current wording (20270131400000); a few have neither, so initials show too.
import type { AppApi, ChampionsCategory, ChampionsPeriod, ChampionsPeriodBoard, ChampionsScope, Features } from '../../../src/app/api'

const NAMES = ['Imani Okafor', 'Benny Laurent', 'Noor Haddad', 'Ayo Adebayo', 'Aiko Tanaka', 'Grace Mwangi', 'Jules Moreau', 'Kofi Mensah', 'Elena Rossi', 'Sam Okoro']
const INTERESTS = ['Food & cooking', 'Comedy', 'Art', 'Gaming', 'Travel', 'Wellness', null, 'Music', 'Books', 'Outdoors']
const BASE: Record<ChampionsScope, number> = { week: 420, month: 1680, all: 9400, clique: 260 }

/** pictured: sample member ids that have a picture in the harness (avatarLinks), in board order; null for initials. */
export function premiumSplitOverrides(base: Partial<AppApi>, pictured: ReadonlyArray<string | null> = []): Partial<AppApi> {
  const PHOTOS = [...pictured, ...Array(10).fill(null)].slice(0, 10) as Array<string | null>
  const q = new URLSearchParams(window.location.search)
  const mode = q.get('champs')
  if (mode === 'off') return {}
  let show = true
  const board = (scope: ChampionsScope, shift = 0): ChampionsPeriodBoard => {
    const names = [...NAMES.slice(shift), ...NAMES.slice(0, shift)].slice(0, scope === 'clique' ? 5 : 10)
    const rows =
      mode === 'empty'
        ? []
        : names.map((displayName, i) => ({
            position: i + 1,
            displayName,
            ...(mode !== 'initials' && PHOTOS[(i + shift) % 10] ? { memberId: PHOTOS[(i + shift) % 10]! } : {}),
            ...(mode !== 'initials' && INTERESTS[(i + shift) % 10] ? { interest: INTERESTS[(i + shift) % 10]! } : {}),
            points: Math.round((BASE[scope] * (1 - i * 0.07)) / 10) * 10,
            movement: i === 3 ? 2 : i === 5 ? -1 : i === 0 ? 0 : null,
            rising: i === 3,
          }))
    return {
      scope,
      showInChampions: show,
      me: show && mode !== 'empty' ? { position: 14, points: Math.round(BASE[scope] * 0.31), movement: 3 } : null,
      rows,
      rising: rows.length ? [{ displayName: names[3], gained: 2 }] : [],
    }
  }
  return {
    features: async () => ({ ...((await base.features!()) as Features), communityChampions: true, championsPeriods: q.get('prod') !== '1', ...(q.get('prod') === '1' ? { livePoints: false } : {}) }),
    champions: async (period: ChampionsPeriod) => {
      const b = board(period)
      return { period, showInChampions: b.showInChampions, me: b.me ? { position: b.me.position, points: b.me.points } : null, rows: b.rows.map(({ position, displayName, points, memberId, interest }) => ({ position, displayName, points, memberId, interest })) }
    },
    championsOptIn: async () => ({ optInWording: '2026-12-25', myOptInWording: mode === 'initials' ? null : '2026-12-25', showInChampions: show }),
    championsPeriod: async (scope: ChampionsScope) => board(scope),
    championsCategory: async (scope: ChampionsPeriod, category: ChampionsCategory) => board(scope, category === 'creators' ? 2 : 4),
    setShowInChampions: async (next: boolean) => {
      show = next
      return true
    },
  } as Partial<AppApi>
}
