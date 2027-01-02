import { X } from 'lucide-react'
import { HOMEPAGE_COPY } from '../copy'

// The homepage illustrations (Dec 29 rebuild), drawn in the calm app
// palette. Decorative drawings: each has a text alternative, and the only
// words in them come from copy.ts. Nothing in them is measured data.

const why = HOMEPAGE_COPY.why
const where = HOMEPAGE_COPY.where

const INK = '#101a36'
const INK2 = '#4a5270'
const COBALT = '#2447a6'
const CORAL = '#ff6b4a'
const CORAL_TEXT = '#b8391c'
const SAFFRON = '#ffc233'

/** WHY beat one: followers climb steadily while the people who see each post swing, mostly down. */
export function ReachChart() {
  const bars = [120, 52, 96, 34, 58, 26, 18, 30, 14]
  return (
    <svg viewBox="0 0 420 330" role="img" aria-label="Illustration: your follower count keeps climbing, but the number of people who see each post jumps around and mostly falls." className="h-auto w-full">
      <defs>
        <linearGradient id="lp-reach-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={COBALT} stopOpacity=".28" />
          <stop offset="1" stopColor={COBALT} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="lp-reach-bar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff8a6e" />
          <stop offset="1" stopColor={CORAL} />
        </linearGradient>
        <filter id="lp-reach-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor={INK} floodOpacity=".16" />
        </filter>
      </defs>
      <circle cx="370" cy="40" r="46" fill={SAFFRON} opacity=".35" />
      <circle cx="40" cy="300" r="30" fill="#7cc7b8" opacity=".35" />
      <rect x="30" y="34" width="360" height="262" rx="26" fill="#fff" filter="url(#lp-reach-shadow)" />
      <circle cx="62" cy="68" r="14" fill="#e4ebfc" />
      <path d="M56 73l4-5 4 3 5-7" stroke={COBALT} strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <text x="86" y="65" fontFamily="'Inter Variable', Inter, sans-serif" fontSize="12" fill={INK2} fontWeight="600">{why.chart.followers}</text>
      <text x="86" y="82" fontFamily="'Archivo Variable', Archivo, sans-serif" fontSize="13.5" fontWeight="900" fill={COBALT}>{why.chart.followersValue}</text>
      <circle cx="234" cy="68" r="14" fill="#ffe9e3" />
      <circle cx="234" cy="68" r="5" fill="none" stroke={CORAL} strokeWidth="2.4" />
      <path d="M225 68q9-9 18 0q-9 9-18 0" fill="none" stroke={CORAL} strokeWidth="2" />
      <text x="256" y="65" fontFamily="'Inter Variable', Inter, sans-serif" fontSize="12" fill={INK2} fontWeight="600">{why.chart.seen}</text>
      <text x="256" y="82" fontFamily="'Archivo Variable', Archivo, sans-serif" fontSize="13.5" fontWeight="900" fill={CORAL_TEXT}>{why.chart.seenValue}</text>
      <path d="M54 250 C 130 236 210 196 366 116 L366 274 L54 274 Z" fill="url(#lp-reach-fill)" />
      <path d="M54 250 C 130 236 210 196 366 116" fill="none" stroke={COBALT} strokeWidth="5" strokeLinecap="round" />
      <g fill="url(#lp-reach-bar)">
        {bars.map((h, i) => (
          <rect key={i} x={66 + i * 34} y={274 - h} width="22" height={h} rx="8" />
        ))}
      </g>
      <circle cx="366" cy="116" r="8" fill="#fff" stroke={COBALT} strokeWidth="4" />
      <rect x="49" y="102" width="56" height="26" rx="13" fill={INK} />
      <text x="77" y="119" textAnchor="middle" fontFamily="'Archivo Variable', Archivo, sans-serif" fontWeight="900" fontSize="13" fill="#fff">???</text>
    </svg>
  )
}

/** WHY beat two: the bills stay level every month while the earnings jump above and mostly below them. */
export function IncomeChart() {
  const months = [58, 142, 40, 92, 26, 120, 34, 50, 22]
  const label = "'Inter Variable', Inter, sans-serif"
  const strong = "'Archivo Variable', Archivo, sans-serif"
  return (
    <svg viewBox="0 0 420 330" role="img" aria-label="Illustration: your bills stay the same every month, but what you earn jumps up one month and falls well below them the next." className="h-auto w-full">
      <defs>
        <linearGradient id="lp-income-bar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd76a" />
          <stop offset="1" stopColor={SAFFRON} />
        </linearGradient>
        <filter id="lp-income-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor={INK} floodOpacity=".16" />
        </filter>
      </defs>
      <rect x="30" y="34" width="360" height="262" rx="26" fill="#fff" filter="url(#lp-income-shadow)" />
      <line x1="50" y1="74" x2="74" y2="74" stroke={COBALT} strokeWidth="5" strokeLinecap="round" />
      <text x="86" y="65" fontFamily={label} fontSize="12" fill={INK2} fontWeight="600">{why.income.bills}</text>
      <text x="86" y="82" fontFamily={strong} fontSize="13.5" fontWeight="900" fill={COBALT}>{why.income.billsValue}</text>
      <rect x="228" y="60" width="18" height="26" rx="6" fill={SAFFRON} />
      <text x="256" y="65" fontFamily={label} fontSize="12" fill={INK2} fontWeight="600">{why.income.earnings}</text>
      <text x="256" y="82" fontFamily={strong} fontSize="13.5" fontWeight="900" fill="#7a5600">{why.income.earningsValue}</text>
      <g fill="url(#lp-income-bar)">
        {months.map((h, i) => (
          <rect key={i} x={58 + i * 35} y={276 - h} width="24" height={h} rx="8" />
        ))}
      </g>
      <line x1="50" y1="186" x2="370" y2="186" stroke={COBALT} strokeWidth="5" strokeLinecap="round" strokeDasharray="1 11" />
    </svg>
  )
}

/** WHY beat three: a removal notice, as on today's platforms, that doesn't say which guideline. Drawn, not a real screen. */
export function UnexplainedRemoval() {
  const t = why.takedown
  return (
    <div role="img" aria-label="Illustration: a notice saying a post was removed for going against the guidelines, without saying which one." className="mx-auto max-w-[340px]">
      <div aria-hidden="true" className="rounded-[26px] bg-white p-5 shadow-[0_24px_40px_-26px_rgb(16_26_54/0.55)]">
        <div className="grid aspect-[16/10] place-items-center rounded-2xl bg-[repeating-linear-gradient(135deg,#eef0f6_0_12px,#e3e5ec_12px_24px)]">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-lp-coral text-white">
            <X className="h-7 w-7" strokeWidth={3} />
          </span>
        </div>
        <p className="mt-4 font-sp-display text-lg font-extrabold text-lp-ink">{t.title}</p>
        <p className="mt-1 text-[15px] text-lp-ink-2">{t.reason}</p>
      </div>
      <p aria-hidden="true" className="ml-auto mr-2 mt-4 w-fit rounded-[20px] rounded-tr-md bg-lp-ink px-4 py-2.5 text-[15px] font-bold text-white">
        {t.question}
      </p>
    </div>
  )
}

/** WHERE: the answer to beat two's chart. A level base from members and supporters every month, with the ad split varying on top. */
export function IncomeStack() {
  const c = where.income.chart
  const extra = [22, 58, 14, 40, 18, 52, 28, 36, 16]
  const label = "'Inter Variable', Inter, sans-serif"
  const strong = "'Archivo Variable', Archivo, sans-serif"
  return (
    <svg viewBox="0 0 420 300" role="img" aria-label="Illustration: every month starts from the same level of support from members and supporters, and the ad split adds a little more on top, different each month." className="h-auto w-full">
      <rect x="10" y="10" width="400" height="280" rx="26" fill="#fff" />
      <rect x="34" y="36" width="18" height="26" rx="6" fill={COBALT} />
      <text x="62" y="45" fontFamily={label} fontSize="12" fill={INK2} fontWeight="600">{c.members}</text>
      <text x="62" y="62" fontFamily={strong} fontSize="14" fontWeight="900" fill={COBALT}>{c.membersValue}</text>
      <rect x="262" y="36" width="18" height="26" rx="6" fill={SAFFRON} />
      <text x="290" y="45" fontFamily={label} fontSize="12" fill={INK2} fontWeight="600">{c.ads}</text>
      <text x="290" y="62" fontFamily={strong} fontSize="14" fontWeight="900" fill="#7a5600">{c.adsValue}</text>
      {extra.map((h, i) => (
        <g key={i}>
          <rect x={36 + i * 39.5} y={148 - h} width="30" height={h} rx="8" fill={SAFFRON} />
          <rect x={36 + i * 39.5} y={152} width="30" height="116" rx="8" fill={COBALT} />
        </g>
      ))}
    </svg>
  )
}

/** WHERE: one coin split down the middle, half to creators, half to Splitpost. */
export function SplitCoin() {
  return (
    <svg viewBox="40 0 280 275" role="img" aria-label="Illustration: one coin split down the middle, half to creators and half to Splitpost." className="mx-auto h-auto w-full max-w-[360px]">
      <defs>
        <linearGradient id="lp-coin-l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffd76a" /><stop offset="1" stopColor="#f0a800" /></linearGradient>
        <linearGradient id="lp-coin-r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c8ece4" /><stop offset="1" stopColor="#7cc7b8" /></linearGradient>
        <radialGradient id="lp-coin-glow"><stop offset="0" stopColor={SAFFRON} stopOpacity=".35" /><stop offset="1" stopColor={SAFFRON} stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="180" cy="140" r="150" fill="url(#lp-coin-glow)" />
      <circle cx="180" cy="140" r="110" fill="#fff" />
      <path d="M174 30.2 A110 110 0 0 0 174 249.8 Z" fill="url(#lp-coin-l)" />
      <path d="M186 30.2 A110 110 0 0 1 186 249.8 Z" fill="url(#lp-coin-r)" />
      <g fill={SAFFRON}>
        <path d="M180 6l4 9 9 4-9 4-4 9-4-9-9-4 9-4Z" />
        <path d="M180 248l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" />
      </g>
      <text x="112" y="154" textAnchor="middle" fontFamily="'Archivo Variable', Archivo, sans-serif" fontWeight="900" fontSize="42" fill={INK}>50</text>
      <text x="248" y="154" textAnchor="middle" fontFamily="'Archivo Variable', Archivo, sans-serif" fontWeight="900" fontSize="42" fill={INK}>50</text>
    </svg>
  )
}
