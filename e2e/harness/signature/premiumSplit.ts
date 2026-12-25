// TEST ONLY (never deployed): the v8 My Split + Champions screenshots under ?sp=premium. Sample Community Champions
// boards (Weekly, Monthly, All-time, My Clique and the two categories) for sample names only, with other members' points
// rounded to the nearest 10 as the server sends them and the member's own exact; champions_periods on.
//   &champs=empty   every board empty (the "warming up" state)
//   &champs=off     no boards (the page's "isn't available" state)
import type { AppApi, ChampionsCategory, ChampionsPeriod, ChampionsPeriodBoard, ChampionsScope, Features } from '../../../src/app/api'

const NAMES = ['Imani Okafor', 'Benny Laurent', 'Noor Haddad', 'Ayo Adebayo', 'Aiko Tanaka', 'Grace Mwangi', 'Jules Moreau', 'Kofi Mensah', 'Elena Rossi', 'Sam Okoro']
const BASE: Record<ChampionsScope, number> = { week: 420, month: 1680, all: 9400, clique: 260 }

export function premiumSplitOverrides(base: Partial<AppApi>): Partial<AppApi> {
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
    features: async () => ({ ...((await base.features!()) as Features), communityChampions: true, championsPeriods: true }),
    champions: async (period: ChampionsPeriod) => {
      const b = board(period)
      return { period, showInChampions: b.showInChampions, me: b.me ? { position: b.me.position, points: b.me.points } : null, rows: b.rows.map(({ position, displayName, points }) => ({ position, displayName, points })) }
    },
    championsPeriod: async (scope: ChampionsScope) => board(scope),
    championsCategory: async (scope: ChampionsPeriod, category: ChampionsCategory) => board(scope, category === 'creators' ? 2 : 4),
    setShowInChampions: async (next: boolean) => {
      show = next
      return true
    },
  } as Partial<AppApi>
}
