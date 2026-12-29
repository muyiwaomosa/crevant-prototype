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
      <text x="86" y="82" fontFamily="'Archivo Variable', Archivo, sans-serif" fontSize="16" fontWeight="900" fill={COBALT}>{why.chart.followersValue}</text>
      <circle cx="234" cy="68" r="14" fill="#ffe9e3" />
      <circle cx="234" cy="68" r="5" fill="none" stroke={CORAL} strokeWidth="2.4" />
      <path d="M225 68q9-9 18 0q-9 9-18 0" fill="none" stroke={CORAL} strokeWidth="2" />
      <text x="256" y="65" fontFamily="'Inter Variable', Inter, sans-serif" fontSize="12" fill={INK2} fontWeight="600">{why.chart.seen}</text>
      <text x="256" y="82" fontFamily="'Archivo Variable', Archivo, sans-serif" fontSize="15" fontWeight="900" fill={CORAL_TEXT}>{why.chart.seenValue}</text>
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

function Person({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cx="0" cy="-13" r="7" />
      <path d="M-10 9 Q-10 -3 0 -3 Q10 -3 10 9 Z" />
    </g>
  )
}

function Coin({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="9" fill={SAFFRON} stroke="#e0a400" strokeWidth="2" />
      <circle r="3.5" fill="#8a6200" />
    </g>
  )
}

/** WHY beat two: the platform at the top collecting coins, a few creators below, and rows of creators holding it all up. */
export function Pyramid() {
  const bottom = [90, 124, 158, 192, 226, 260, 294, 328]
  const row2 = [140, 176, 210, 244, 280]
  return (
    <svg viewBox="0 0 420 360" role="img" aria-label="Illustration: a pyramid. The platform sits at the top collecting coins, a few creators below it get a little, and rows of creators at the bottom hold it all up." className="h-auto w-full">
      <defs>
        <linearGradient id="lp-pyr-1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd76a" /><stop offset="1" stopColor={SAFFRON} /></linearGradient>
        <linearGradient id="lp-pyr-2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6d8fe0" /><stop offset="1" stopColor={COBALT} /></linearGradient>
        <linearGradient id="lp-pyr-3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a3a6e" /><stop offset="1" stopColor={INK} /></linearGradient>
        <filter id="lp-pyr-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="12" stdDeviation="12" floodColor={INK} floodOpacity=".22" />
        </filter>
      </defs>
      <g filter="url(#lp-pyr-shadow)">
        <polygon points="210,40 262,118 158,118" fill="url(#lp-pyr-1)" />
        <polygon points="154,124 266,124 312,194 108,194" fill="url(#lp-pyr-2)" />
        <polygon points="104,200 316,200 380,300 40,300" fill="url(#lp-pyr-3)" />
      </g>
      <g fill={INK}><rect x="192" y="86" width="36" height="24" rx="2" /><polygon points="186,88 210,70 234,88" /></g>
      <g fill="#ffd76a"><rect x="198" y="92" width="5" height="14" /><rect x="208" y="92" width="5" height="14" /><rect x="218" y="92" width="5" height="14" /></g>
      <Coin x={150} y={44} /><Coin x={270} y={36} /><Coin x={286} y={66} /><Coin x={132} y={74} /><Coin x={246} y={14} />
      <g fill="#fff"><Person x={186} y={172} /><Person x={234} y={172} /></g>
      <g fill="#c9d3f0">
        {bottom.map((x) => <Person key={`b${x}`} x={x} y={276} />)}
        {row2.map((x) => <Person key={`r${x}`} x={x} y={236} />)}
      </g>
      <g fontFamily="'Inter Variable', Inter, sans-serif" fontWeight="700" fontSize="13">
        <text x="292" y="104" fill="#7a5600">{why.pyramid.top}</text>
        <text x="320" y="166" fill={COBALT}>{why.pyramid.middle}</text>
        <text x="210" y="332" textAnchor="middle" fill={INK}>{why.pyramid.bottom}</text>
      </g>
    </svg>
  )
}

/** WHERE: one coin split down the middle, half to creators, half to Splitpost. */
export function SplitCoin() {
  return (
    <svg viewBox="0 0 360 300" role="img" aria-label="Illustration: one coin split down the middle, half to creators and half to Splitpost." className="mx-auto h-auto w-full max-w-[360px]">
      <defs>
        <linearGradient id="lp-coin-l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffd76a" /><stop offset="1" stopColor="#f0a800" /></linearGradient>
        <linearGradient id="lp-coin-r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c8ece4" /><stop offset="1" stopColor="#7cc7b8" /></linearGradient>
        <radialGradient id="lp-coin-glow"><stop offset="0" stopColor={SAFFRON} stopOpacity=".35" /><stop offset="1" stopColor={SAFFRON} stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="180" cy="140" r="150" fill="url(#lp-coin-glow)" />
      <circle cx="180" cy="140" r="110" fill="#1c2648" />
      <path d="M174 30.2 A110 110 0 0 0 174 249.8 Z" fill="url(#lp-coin-l)" />
      <path d="M186 30.2 A110 110 0 0 1 186 249.8 Z" fill="url(#lp-coin-r)" />
      <g fill={SAFFRON}>
        <path d="M180 6l4 9 9 4-9 4-4 9-4-9-9-4 9-4Z" />
        <path d="M180 248l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" />
      </g>
      <text x="112" y="154" textAnchor="middle" fontFamily="'Archivo Variable', Archivo, sans-serif" fontWeight="900" fontSize="42" fill={INK}>50</text>
      <text x="248" y="154" textAnchor="middle" fontFamily="'Archivo Variable', Archivo, sans-serif" fontWeight="900" fontSize="42" fill={INK}>50</text>
      <text x="112" y="290" textAnchor="middle" fontSize="15" fill="#c3c8da" fontFamily="'Inter Variable', Inter, sans-serif" fontWeight="600">{where.coin.left}</text>
      <text x="248" y="290" textAnchor="middle" fontSize="15" fill="#c3c8da" fontFamily="'Inter Variable', Inter, sans-serif" fontWeight="600">{where.coin.right}</text>
    </svg>
  )
}

/** Coins for the reaction comparison: none for the original, a stack for the reaction. */
export function CoinStack({ full }: { full: boolean }) {
  return (
    <svg viewBox="0 0 28 22" aria-hidden="true" className="h-4 w-5 shrink-0 min-[380px]:h-5 min-[380px]:w-6">
      {full ? (
        <g fill={SAFFRON} stroke="#c98d00" strokeWidth="1.2">
          <ellipse cx="14" cy="17" rx="9" ry="3.5" />
          <ellipse cx="14" cy="12.5" rx="9" ry="3.5" />
          <ellipse cx="14" cy="8" rx="9" ry="3.5" />
        </g>
      ) : (
        <ellipse cx="14" cy="17" rx="9" ry="3.5" fill="none" stroke={INK2} strokeWidth="1.4" strokeDasharray="3 2" />
      )}
    </svg>
  )
}
