import clsx from 'clsx'
import type { RefObject } from 'react'
import { SURFACE, StyledText } from './postStyle'
import { ALIGNS, BACKGROUNDS, MARK_KINDS, PLAIN, isPlain, toCharRange, toggleMark, type Align, type Background, type MarkKind, type TextStyle } from './textStyle'

/**
 * SP-PRODUCT-004 2.7 (creator_styling): the Aa panel in the simplified composer. Emphasis goes on the words the
 * creator has selected; the background and alignment apply to the whole post. The preview below is the card as it
 * will show, built from the same pieces the feed uses. Text posts only: the composer hides this once media is added.
 */

const MARK_LABEL: Record<MarkKind, string> = { bold: 'Bold', cobalt: 'Cobalt', underline: 'Underline' }
const BG_LABEL: Record<Background, string> = { white: 'White', seafoam: 'Seafoam', cobalt: 'Cobalt', midnight: 'Midnight' }
const ALIGN_LABEL: Record<Align, string> = { left: 'Left', center: 'Centre' }

export function StylePanel({
  text,
  style,
  onChange,
  textRef,
  disabled,
}: {
  text: string
  style: TextStyle
  onChange: (next: TextStyle) => void
  textRef: RefObject<HTMLTextAreaElement | null>
  disabled: boolean
}) {
  function mark(kind: MarkKind) {
    const el = textRef.current
    if (!el) return
    const { start, end } = toCharRange(text, el.selectionStart ?? 0, el.selectionEnd ?? 0)
    if (end <= start) return
    onChange(toggleMark(style, start, end, kind))
  }
  const chip = (on: boolean) =>
    clsx('inline-flex min-h-11 items-center rounded-full px-3.5 text-meta font-semibold disabled:opacity-50', on ? 'bg-brand-600 text-white' : 'border border-hairline text-ink-700')
  return (
    <div className="space-y-3 rounded-2xl border border-hairline p-3" data-testid="composer-style-panel">
      <div>
        <p className="text-meta font-semibold text-ink-700">Emphasis</p>
        <p className="text-meta text-ink-500">Select words in your post, then choose.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {MARK_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              disabled={disabled}
              // Keeps the selection in the text while the button is pressed.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => mark(k)}
              className={chip(false)}
              data-testid={`style-mark-${k}`}
            >
              {MARK_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
      <div role="radiogroup" aria-label="Background">
        <p className="text-meta font-semibold text-ink-700">Background</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {BACKGROUNDS.map((b) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={style.background === b}
              disabled={disabled}
              onClick={() => onChange({ ...style, background: b })}
              className={chip(style.background === b)}
              data-testid={`style-bg-${b}`}
            >
              <span className={clsx('mr-2 inline-block size-4 rounded-full border border-hairline', SURFACE[b])} aria-hidden="true" />
              {BG_LABEL[b]}
            </button>
          ))}
        </div>
      </div>
      <div role="radiogroup" aria-label="Alignment">
        <p className="text-meta font-semibold text-ink-700">Alignment</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {ALIGNS.map((a) => (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={style.align === a}
              disabled={disabled}
              onClick={() => onChange({ ...style, align: a })}
              className={chip(style.align === a)}
              data-testid={`style-align-${a}`}
            >
              {ALIGN_LABEL[a]}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-meta font-semibold text-ink-700">Preview</p>
        <div
          className={clsx('mt-2 rounded-card px-4 py-3.5 shadow-card', SURFACE[style.background], style.align === 'center' && 'text-center')}
          data-testid="composer-style-preview"
          data-surface={style.background}
          data-align={style.align}
        >
          <p className="whitespace-pre-wrap break-words text-subhead leading-relaxed text-sp-ink">
            {text.trim() ? <StyledText text={text} offset={0} marks={style.marks} /> : <span className="text-sp-muted">Your words will show here.</span>}
          </p>
        </div>
      </div>
      {!isPlain(style) && (
        <button type="button" disabled={disabled} onClick={() => onChange(PLAIN)} className="min-h-11 text-meta font-semibold text-brand-700" data-testid="style-reset">
          Back to plain
        </button>
      )}
    </div>
  )
}
