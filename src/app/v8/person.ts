import type { CSSProperties } from 'react'

/**
 * The calmer look (design_v3; founder approved, Dec 28, 2026): white, familiar screens, where the colour belongs to the
 * people. Every person has one colour, the same everywhere they show: the ring on their picture, the tint behind their
 * profile card, the React pill under their post. It comes from their id, so nothing is stored or read.
 *
 * Each colour is four values: `ring` (the line, the author's band, the buttons), `on` (text on that), `tint` (a soft
 * ground) and `ink` (text on the tint). Both pairs are AA (person.test.ts). Dark uses the ring over the page's own surface with white text (feed.css).
 */
export type PersonColour = { name: string; ring: string; tint: string; ink: string; on: string }

export const PERSON_COLOURS: readonly PersonColour[] = [
  { name: 'cobalt', ring: '#2447A6', tint: '#E4EBFC', ink: '#2447A6', on: '#FFFFFF' },
  { name: 'coral', ring: '#FF6B4A', tint: '#FFE9E3', ink: '#A83418', on: '#101A36' },
  { name: 'saffron', ring: '#FFC233', tint: '#FFF3D3', ink: '#7A5600', on: '#101A36' },
  { name: 'seafoam', ring: '#7CC7B8', tint: '#E0F3EF', ink: '#1F6B5D', on: '#101A36' },
  { name: 'violet', ring: '#5D4BC2', tint: '#ECE8FC', ink: '#5645B5', on: '#FFFFFF' },
  { name: 'apricot', ring: '#F0A066', tint: '#FDEDDF', ink: '#8A4A18', on: '#101A36' },
]

/** The person's place in the palette, from their id. */
export function personIndex(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return h % PERSON_COLOURS.length
}

export const personColour = (id: string): PersonColour => PERSON_COLOURS[personIndex(id)]

const vars = (c: PersonColour) => ({ '--pc': c.ring, '--pt': c.tint, '--pi': c.ink, '--po': c.on }) as CSSProperties

/** The person's colour as the variables feed.css reads (--pc ring, --pt tint, --pi ink, --po text on the ring colour). */
export const personStyle = (id: string): CSSProperties => vars(personColour(id))

/** A colour by its place, for things that are not people (topics, ways to earn). */
export const colourStyle = (index: number): CSSProperties => vars(PERSON_COLOURS[((index % PERSON_COLOURS.length) + PERSON_COLOURS.length) % PERSON_COLOURS.length])

/** People in a row: each keeps their own colour, unless the one before has it too, then the next in the palette. */
export function rowColours(ids: readonly string[]): PersonColour[] {
  let before = -1
  return ids.map((id) => {
    let i = personIndex(id)
    if (i === before) i = (i + 1) % PERSON_COLOURS.length
    before = i
    return PERSON_COLOURS[i]
  })
}
