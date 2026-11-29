import type { ReactNode } from 'react'

/**
 * Renders an approved policy text (Markdown, exactly as approved) as React
 * elements. Deliberately small: headings, paragraphs, bulleted and numbered
 * lists, tables, quotes, rules, bold, italics and links. Nothing is inserted
 * as HTML, so the text can't add markup or scripts. Links are kept only for
 * https, mailto and this site's own paths; anything else stays plain text.
 * The first "# Title" line is left out: the page shows it as its title
 * (policyTitle). Everything else, including any label such as "not legally
 * reviewed", is shown as written.
 */

/** The text's own title (its first "# " heading), if it has one. */
export function policyTitle(markdown: string): string | null {
  return /^#\s+(.+)$/m.exec(markdown)?.[1].trim() ?? null
}

type Block =
  | { kind: 'heading'; level: 2 | 3 | 4; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'quote'; text: string }
  | { kind: 'rule' }

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())

export function parsePolicy(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  let titleSkipped = false
  while (i < lines.length) {
    const line = lines[i]
    const t = line.trim()
    if (!t) {
      i++
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(t)
    if (h) {
      if (h[1].length === 1 && !titleSkipped) titleSkipped = true
      else blocks.push({ kind: 'heading', level: Math.min(4, Math.max(2, h[1].length)) as 2 | 3 | 4, text: h[2] })
      i++
      continue
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) {
      blocks.push({ kind: 'rule' })
      i++
      continue
    }
    if (t.startsWith('|') && i + 1 < lines.length && /^\|?\s*:?-{3,}/.test(lines[i + 1].trim())) {
      const head = cells(t)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]))
      blocks.push({ kind: 'table', head, rows })
      continue
    }
    if (t.startsWith('>')) {
      const parts: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) parts.push(lines[i++].trim().replace(/^>\s?/, ''))
      blocks.push({ kind: 'quote', text: parts.join(' ') })
      continue
    }
    const item = /^([*-]|\d+\.)\s+(.*)$/
    const m = item.exec(t)
    if (m) {
      const ordered = /\d/.test(m[1])
      const items: string[] = []
      while (i < lines.length) {
        const l = lines[i]
        const mm = item.exec(l.trim())
        if (mm && /\d/.test(mm[1]) === ordered && !/^\s{2,}/.test(l)) {
          items.push(mm[2])
        } else if (l.trim() && /^\s+/.test(l) && items.length) {
          items[items.length - 1] += ' ' + l.trim()
        } else break
        i++
      }
      blocks.push({ kind: 'list', ordered, items })
      continue
    }
    const parts: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|>|\||([*-]|\d+\.)\s|-{3,}$)/.test(lines[i].trim())) parts.push(lines[i++].trim())
    blocks.push({ kind: 'paragraph', text: parts.join(' ') })
  }
  return blocks
}

const SAFE_HREF = /^(https:\/\/|mailto:|\/(?!\/))/

/** Bold, italics and links within one line of text. */
export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  let k = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) out.push(<strong key={k++}>{inline(m[1])}</strong>)
    else if (m[2] !== undefined) out.push(<em key={k++}>{inline(m[2])}</em>)
    else if (SAFE_HREF.test(m[4]))
      out.push(
        <a key={k++} href={m[4]} className="font-semibold text-brand-700 underline underline-offset-2">
          {m[3]}
        </a>,
      )
    else out.push(m[3])
    last = re.lastIndex
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function PolicyText({ markdown }: { markdown: string }) {
  return (
    <div data-testid="policy-text" className="leading-relaxed text-ink-700">
      {parsePolicy(markdown).map((b, n) => {
        switch (b.kind) {
          case 'heading': {
            const H = `h${b.level}` as 'h2' | 'h3' | 'h4'
            return (
              <H key={n} className={b.level === 2 ? 'mt-10 font-display text-xl font-bold text-ink-900' : 'mt-6 font-display text-lg font-bold text-ink-900'}>
                {inline(b.text)}
              </H>
            )
          }
          case 'paragraph':
            return (
              <p key={n} className="mt-3">
                {inline(b.text)}
              </p>
            )
          case 'list': {
            const L = b.ordered ? 'ol' : 'ul'
            return (
              <L key={n} className={`mt-3 space-y-2 pl-6 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it)}</li>
                ))}
              </L>
            )
          }
          case 'table':
            return (
              <div key={n} className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="Table">
                <table className="w-full text-left text-[14px]">
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} scope="col" className="border-b border-ink-200 py-2 pr-3 font-semibold text-ink-900">
                          {inline(c)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, x) => (
                          <td key={x} className="border-b border-ink-100 py-2 pr-3 align-top">
                            {inline(c)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case 'quote':
            return (
              <blockquote key={n} className="mt-4 border-l-4 border-ink-200 pl-4">
                {inline(b.text)}
              </blockquote>
            )
          case 'rule':
            return <hr key={n} className="mt-8 border-ink-100" />
        }
      })}
    </div>
  )
}
