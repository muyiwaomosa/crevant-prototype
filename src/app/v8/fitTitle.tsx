import { useLayoutEffect, useState, type CSSProperties } from 'react'

/**
 * v8.1 (design_v3): big Archivo capital titles that never break inside a word (the founder's Production screenshot showed
 * "FAITH & SPIRITUALI / TY"). The CSS sizes the type from the title's longest word (--v8d-fit, its letters: see
 * discover.css and catch-up.css); useFitWords then shrinks the few titles the estimate misses. Wrapping happens only
 * between words, never with a hyphen.
 */

/** The longest word of a title, in letters: the type is sized so that word fits (titles never break inside a word). */
export function longestWord(title: string): number {
  return Math.max(1, ...title.split(/\s+/).map((w) => [...w].length))
}

/**
 * Shrinks an element's font until its longest word fits its width (never breaking inside a word). The CSS first sizes
 * the type from the longest word (--v8d-fit); this only corrects the few titles the estimate misses. Inert where the
 * browser measures nothing (tests).
 */
export function useFitWords<T extends HTMLElement>(text: string): (el: T | null) => void {
  const [el, setEl] = useState<T | null>(null)
  useLayoutEffect(() => {
    if (!el) return
    const fit = () => {
      el.style.fontSize = ''
      const w = el.clientWidth
      if (!w) return
      for (let i = 0; i < 6 && el.scrollWidth > w + 1; i++) {
        const size = parseFloat(getComputedStyle(el).fontSize)
        el.style.fontSize = `${Math.floor(size * (w / el.scrollWidth) * 10) / 10}px`
      }
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    void document.fonts?.ready.then(fit)
    return () => ro.disconnect()
  }, [el, text])
  return setEl
}

/** A title sized to fit its longest word (see useFitWords). */
export function FitTitle({ text, className, as: As = 'span', testId }: { text: string; className: string; as?: 'span' | 'h1' | 'b'; testId?: string }) {
  const ref = useFitWords<HTMLElement>(text)
  return (
    <As ref={ref as never} className={className} style={{ '--v8d-fit': longestWord(text) } as CSSProperties} data-testid={testId}>
      {text}
    </As>
  )
}
