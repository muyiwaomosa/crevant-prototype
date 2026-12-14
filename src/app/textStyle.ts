/**
 * SP-PRODUCT-004 2.7 (creator_styling): a text post's styling, chosen by its creator. Stored with the post as a small
 * description (never markup) and checked twice: by the server when saved, and here when read, against the post's
 * text as it is now. Anything that doesn't fit (an unknown value, a mark past the end after an edit, overlapping
 * marks) is dropped, so the post always falls back to plain text exactly as before.
 *
 * Positions count characters as people see them (code points), so emoji never split.
 * Words are only ever emphasised because the creator chose them: nothing here picks words automatically.
 */

export const BACKGROUNDS = ['white', 'seafoam', 'cobalt', 'midnight'] as const
export const ALIGNS = ['left', 'center'] as const
export const MARK_KINDS = ['bold', 'cobalt', 'underline'] as const
export const MAX_MARKS = 20

export type Background = (typeof BACKGROUNDS)[number]
export type Align = (typeof ALIGNS)[number]
export type MarkKind = (typeof MARK_KINDS)[number]
export type Mark = { start: number; end: number; kind: MarkKind }
export type TextStyle = { v: 1; background: Background; align: Align; marks: Mark[] }

export const PLAIN: TextStyle = { v: 1, background: 'white', align: 'left', marks: [] }

export const isPlain = (s: TextStyle | null | undefined) =>
  !s || (s.background === 'white' && s.align === 'left' && s.marks.length === 0)

const chars = (body: string) => Array.from(body)

/** The style if it is valid for this text, otherwise null (show plain). Marks of one kind never overlap. */
export function parseTextStyle(raw: unknown, body: string): TextStyle | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (r.v !== 1) return null
  if (!BACKGROUNDS.includes(r.background as Background) || !ALIGNS.includes(r.align as Align)) return null
  if (!Array.isArray(r.marks) || r.marks.length > MAX_MARKS) return null
  const length = chars(body).length
  const marks: Mark[] = []
  for (const m of r.marks as unknown[]) {
    if (!m || typeof m !== 'object') return null
    const { start, end, kind } = m as Record<string, unknown>
    if (!Number.isInteger(start) || !Number.isInteger(end) || !MARK_KINDS.includes(kind as MarkKind)) return null
    if ((start as number) < 0 || (end as number) <= (start as number) || (end as number) > length) return null
    marks.push({ start: start as number, end: end as number, kind: kind as MarkKind })
  }
  for (const k of MARK_KINDS) {
    const same = marks.filter((m) => m.kind === k).sort((a, b) => a.start - b.start)
    for (let i = 1; i < same.length; i++) if (same[i].start < same[i - 1].end) return null
  }
  return { v: 1, background: r.background as Background, align: r.align as Align, marks: [...marks].sort((a, b) => a.start - b.start || a.end - b.end) }
}

export type Run = { text: string; kinds: MarkKind[] }

/** The text split into runs, each with the marks that cover it (in a fixed order). */
export function styledRuns(body: string, marks: Mark[]): Run[] {
  const cs = chars(body)
  const cuts = new Set<number>([0, cs.length])
  for (const m of marks) {
    cuts.add(m.start)
    cuts.add(m.end)
  }
  const points = [...cuts].filter((c) => c >= 0 && c <= cs.length).sort((a, b) => a - b)
  const runs: Run[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]]
    const kinds = MARK_KINDS.filter((k) => marks.some((m) => m.kind === k && m.start <= a && m.end >= b))
    const text = cs.slice(a, b).join('')
    const last = runs[runs.length - 1]
    if (last && last.kinds.join() === kinds.join()) last.text += text
    else runs.push({ text, kinds })
  }
  return runs
}

/** Code point positions for a UTF-16 selection in a text box. */
export function toCharRange(body: string, from: number, to: number): { start: number; end: number } {
  const a = Math.min(from, to)
  const b = Math.max(from, to)
  return { start: chars(body.slice(0, a)).length, end: chars(body.slice(0, b)).length }
}

/**
 * Turns one kind of emphasis on for the chosen words, or off if they already all have it. Marks of that kind that
 * touch or overlap are merged, so the description stays small.
 */
export function toggleMark(style: TextStyle, start: number, end: number, kind: MarkKind): TextStyle {
  if (end <= start) return style
  const same = style.marks.filter((m) => m.kind === kind)
  const others = style.marks.filter((m) => m.kind !== kind)
  const covered = same.some((m) => m.start <= start && m.end >= end)
  let next: Mark[]
  if (covered) {
    next = []
    for (const m of same) {
      if (m.end <= start || m.start >= end) next.push(m)
      else {
        if (m.start < start) next.push({ start: m.start, end: start, kind })
        if (m.end > end) next.push({ start: end, end: m.end, kind })
      }
    }
  } else {
    let s = start
    let e = end
    next = []
    for (const m of same) {
      if (m.end < s || m.start > e) next.push(m)
      else {
        s = Math.min(s, m.start)
        e = Math.max(e, m.end)
      }
    }
    next.push({ start: s, end: e, kind })
  }
  const marks = [...others, ...next].sort((a, b) => a.start - b.start || a.end - b.end)
  if (marks.length > MAX_MARKS) return style
  return { ...style, marks }
}

/** After the text changes, keeps only marks that still fit (the composer drops the rest rather than guess). */
export function fitMarks(style: TextStyle, body: string): TextStyle {
  const length = chars(body).length
  return { ...style, marks: style.marks.filter((m) => m.end <= length) }
}

/**
 * Keeps marks on the same words while the creator edits. The edit is the part between the common start and the
 * common end of the old and new text: marks before it stay, marks after it move with it, typing strictly inside a mark
 * grows the mark, and a mark the edit cuts keeps the parts outside the edit.
 */
export function shiftMarks(style: TextStyle, before: string, after: string): TextStyle {
  if (before === after || style.marks.length === 0) return style
  const a = chars(before)
  const b = chars(after)
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const oldEnd = a.length - tail
  const delta = b.length - a.length
  const marks: Mark[] = []
  for (const m of style.marks) {
    if (m.end <= head) marks.push(m)
    else if (m.start >= oldEnd) marks.push({ ...m, start: m.start + delta, end: m.end + delta })
    else if (m.start <= head && m.end >= oldEnd) marks.push({ ...m, end: m.end + delta })
    else {
      if (m.start < head) marks.push({ ...m, end: head })
      if (m.end > oldEnd) marks.push({ ...m, start: oldEnd + delta, end: m.end + delta })
    }
  }
  return { ...style, marks: marks.filter((m) => m.end > m.start) }
}
