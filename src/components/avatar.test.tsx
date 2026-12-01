// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Avatar, avatarRingShadow, type AvatarRing } from './ui'

afterEach(cleanup)

describe('Avatar', () => {
  it('shows the portrait when there is one', () => {
    const { container } = render(<Avatar name="Amara Okafor" hue={18} src="/media/tour/people/amara.jpg" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/media/tour/people/amara.jpg')
    expect(container.querySelector('[data-avatar="initials"]')).toBeNull()
  })
  it('falls back to initials when the portrait fails to load', () => {
    const { container } = render(<Avatar name="Amara Okafor" hue={18} src="/media/tour/people/missing.jpg" />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('[data-avatar="initials"]')?.textContent).toBe('AO')
  })
  it('shows initials when there is no portrait', () => {
    const { container } = render(<Avatar name="Lena Brooks" hue={190} />)
    expect(container.querySelector('[data-avatar="initials"]')?.textContent).toBe('LB')
  })
})

// UX-08: one Avatar. A fixed square box that never takes a text line's
// height, the picture covering it, and the ring drawn on the avatar itself.
describe('Avatar (UX-08: one square avatar, the ring on itself)', () => {
  const SIZES = [20, 24, 28, 32, 40, 44, 52, 56, 64, 72, 88, 112, 128]
  const RINGS: AvatarRing[] = ['none', 'surface', 'cobalt', 'clique']

  it('is a fixed square box at every size from 20 to 128px, with a picture or initials', () => {
    for (const size of SIZES)
      for (const src of ['/media/tour/people/amara.jpg', undefined]) {
        const { container, unmount } = render(<Avatar name="Amara Okafor" hue={18} src={src} size={size} />)
        const box = container.firstElementChild as HTMLElement
        expect(box.tagName).toBe('SPAN')
        expect(box.style.width).toBe(`${size}px`)
        expect(box.style.height).toBe(`${size}px`)
        for (const c of ['inline-flex', 'aspect-square', 'overflow-hidden', 'leading-none', 'shrink-0', 'rounded-full']) expect(box.classList.contains(c), `${c} at ${size}`).toBe(true)
        expect(box.getAttribute('aria-hidden')).toBe('true')
        const img = box.querySelector('img')
        if (src) {
          // The picture fills the box and is cropped, never stretched.
          for (const c of ['block', 'h-full', 'w-full', 'object-cover']) expect(img!.classList.contains(c)).toBe(true)
        } else expect(img).toBeNull()
        unmount()
      }
  })

  it('draws each ring on the avatar itself as a concentric outer shadow (no offset, no blur), never a wrapper', () => {
    for (const size of SIZES)
      for (const ring of RINGS) {
        const { container, unmount } = render(<Avatar name="Lena Brooks" hue={190} size={size} ring={ring} />)
        const box = container.firstElementChild as HTMLElement
        expect(box.dataset.ring).toBe(ring)
        // Nothing around the avatar: the ring can't change its box.
        expect(container.childElementCount).toBe(1)
        if (ring === 'none') expect(box.style.boxShadow).toBe('')
        else {
          expect(box.style.boxShadow).not.toBe('')
          const layers = avatarRingShadow(ring, size)!.split(/,\s(?=0 0 0)/)
          expect(layers).toHaveLength(2)
          for (const layer of layers) expect(layer).toMatch(/^0 0 0 [\d.]+px /)
          const [gap, outer] = layers.map((l) => Number(/^0 0 0 ([\d.]+)px/.exec(l)![1]))
          expect(outer).toBeGreaterThan(gap)
        }
        unmount()
      }
  })

  it('uses the approved colours: seafoam for the Clique, cobalt, and a warm hairline for surface', () => {
    expect(avatarRingShadow('clique', 40)).toContain('var(--color-sp-secondary)')
    expect(avatarRingShadow('cobalt', 40)).toContain('var(--color-brand-600)')
    expect(avatarRingShadow('surface', 40)).toContain('var(--color-hairline)')
    expect(avatarRingShadow('none', 40)).toBeUndefined()
    // The ring scales with the avatar: thicker on the profile picture than in a byline.
    // The approved preview: 0 0 0 2px surface, 0 0 0 3.5px ring; on the profile picture 4px, then out to 6px.
    expect(avatarRingShadow('clique', 88)).toBe('0 0 0 4px var(--avatar-gap, var(--color-card)), 0 0 0 6px var(--color-sp-secondary)')
    expect(avatarRingShadow('clique', 40)).toBe('0 0 0 2px var(--avatar-gap, var(--color-card)), 0 0 0 3.5px var(--color-sp-secondary)')
    expect(avatarRingShadow('cobalt', 24)).toBe('0 0 0 2px var(--avatar-gap, var(--color-card)), 0 0 0 3.5px var(--color-brand-600)')
  })

  it('can be the rounded-square profile picture (radius 28 at 88px), still square', () => {
    const { container } = render(<Avatar name="Amara Okafor" hue={18} size={88} shape="rounded" ring="clique" />)
    const box = container.firstElementChild as HTMLElement
    expect(box.classList.contains('rounded-full')).toBe(false)
    expect(box.style.borderRadius).toBe('28px')
    expect(box.style.width).toBe(box.style.height)
  })
})
