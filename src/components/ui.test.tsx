// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Card, Chip, Sheet, Skeleton, SkeletonCard, ToastProvider, buttonClass, isInSheet, useToast } from './ui'
import { dismissDistance, shouldDismiss } from './swipeDismiss'

afterEach(cleanup)

describe('Cobalt Signature primitives (SP-UX-001 6.2 to 6.5)', () => {
  it('Card: radius 22, the one card shadow and a 1px #ece7dc border (the approved preview)', () => {
    render(<Card className="p-4">Hello</Card>)
    const card = screen.getByText('Hello')
    for (const c of ['rounded-card', 'shadow-card', 'border', 'border-card-edge', 'bg-card', 'p-4']) expect(card.classList.contains(c)).toBe(true)
  })

  it('Sheet: a named modal dialog that takes focus, closes on Escape and gives focus back', () => {
    const onClose = vi.fn()
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const { rerender } = render(
      <Sheet open onClose={onClose} title="Share this post" description="It stays credited to its creator.">
        <button type="button">Copy link</button>
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Share this post' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent).toBe('It stays credited to its creator.')
    expect(document.activeElement).toBe(dialog)
    // A bottom sheet on phones (radius 26 at the top) that rises (not with reduced motion), a centred 440px dialog from 900px.
    expect(dialog.className).toContain('rounded-t-[26px]')
    expect(dialog.className).toContain('desk:rounded-card')
    expect(dialog.className).toContain('desk:w-[440px]')
    expect(screen.getByTestId('sheet-grabber').className).toContain('bg-ink-200')
    expect(dialog.className).toContain('motion-safe:animate-sheet')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    rerender(
      <Sheet open={false} onClose={onClose} title="Share this post">
        <button type="button">Copy link</button>
      </Sheet>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('Sheet: drawn at the top of the page, not inside the menu that opened it (run #25: the phone member bar took the taps)', () => {
    // A sheet declared inside a layered menu (z-20) used to be drawn there too,
    // so on phones the floating member bar (z-40) covered its bottom buttons.
    const { container } = render(
      <div className="absolute z-20" data-testid="menu">
        <Sheet open onClose={() => {}} title="Would you join Priya's membership?">
          <button type="button">Done</button>
        </Sheet>
      </div>,
    )
    const dialog = screen.getByRole('dialog', { name: "Would you join Priya's membership?" })
    expect(container.querySelector('[data-testid="menu"]')!.contains(dialog)).toBe(false)
    const layer = dialog.closest('[data-sheet-layer]')!
    expect(layer.parentElement).toBe(document.body)
    expect(layer.className).toContain('z-[65]')
    // The members area's base text, which it used to inherit from the shell.
    expect(layer.className).toContain('text-body')
    expect(layer.className).toContain('leading-[1.5]')
    expect(isInSheet(screen.getByRole('button', { name: 'Done' }))).toBe(true)
    expect(isInSheet(container.querySelector('[data-testid="menu"]'))).toBe(false)
    expect(isInSheet(null)).toBe(false)
  })

  it('Sheet: focuses itself only when it opens, not when its parent re-renders with a new onClose (arrow-key cropping regression)', () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const calls: string[] = []
    // A parent that passes a new inline onClose on every render, as the picture editors do.
    const view = (n: number) => (
      <Sheet open onClose={() => calls.push(`close ${n}`)} title="Profile picture">
        <div role="slider" aria-valuenow={n} tabIndex={0} data-testid="crop">
          Crop
        </div>
      </Sheet>
    )
    const { rerender } = render(view(0))
    expect(document.activeElement).toBe(screen.getByRole('dialog'))
    const crop = screen.getByTestId('crop')
    crop.focus()
    // Each arrow key re-renders the parent with a new onClose: focus stays on the crop area every time.
    for (let n = 1; n <= 3; n++) {
      rerender(view(n))
      expect(document.activeElement).toBe(crop)
    }
    // Escape still reaches the latest onClose, and focus only goes back when the sheet closes.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(calls).toEqual(['close 3'])
    expect(document.activeElement).toBe(crop)
    rerender(
      <Sheet open={false} onClose={() => {}} title="Profile picture">
        <span />
      </Sheet>,
    )
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  describe('Sheet: swipe down to dismiss (SP-UX-001 r2)', () => {
    // jsdom has no PointerEvent: a MouseEvent with a pointer id and type stands in.
    class FakePointer extends MouseEvent {
      pointerId: number
      pointerType: string
      constructor(type: string, init: MouseEventInit & { pointerId?: number; pointerType?: string } = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 1
        this.pointerType = init.pointerType ?? 'touch'
      }
    }
    const media = (reduce: boolean, desk = false) =>
      vi.fn((q: string) => ({ matches: q.includes('reduce') ? reduce : q.includes('900px') ? desk : false, addEventListener() {}, removeEventListener() {} }))
    const realPointer = (globalThis as { PointerEvent?: unknown }).PointerEvent
    const realMatch = window.matchMedia
    afterEach(() => {
      ;(globalThis as { PointerEvent?: unknown }).PointerEvent = realPointer
      window.matchMedia = realMatch
      vi.useRealTimers()
    })
    function open(onClose = vi.fn()) {
      ;(globalThis as { PointerEvent?: unknown }).PointerEvent = FakePointer
      render(
        <Sheet open onClose={onClose} title="Share this post">
          <button type="button">Copy link</button>
        </Sheet>,
      )
      return { onClose, handle: screen.getByTestId('sheet-handle'), dialog: screen.getByRole('dialog') }
    }
    const drag = (el: HTMLElement, from: number, to: number) => {
      fireEvent(el, new FakePointer('pointerdown', { bubbles: true, clientY: from, button: 0 }))
      fireEvent(el, new FakePointer('pointermove', { bubbles: true, clientY: (from + to) / 2 }))
      fireEvent(el, new FakePointer('pointermove', { bubbles: true, clientY: to }))
    }

    it('thresholds: a quarter of the sheet (64 to 160px), or a quick flick after 16px; a tap never closes', () => {
      expect(dismissDistance(400)).toBe(100)
      expect(dismissDistance(100)).toBe(64)
      expect(dismissDistance(2000)).toBe(160)
      expect(shouldDismiss(120, 0, 400)).toBe(true)
      expect(shouldDismiss(40, 0.1, 400)).toBe(false)
      expect(shouldDismiss(40, 0.9, 400)).toBe(true)
      expect(shouldDismiss(8, 2, 400)).toBe(false)
    })

    it('follows the finger, then closes on release past the threshold; with reduced motion it closes at once, without a slide', () => {
      window.matchMedia = media(true) as unknown as typeof window.matchMedia
      const { onClose, handle, dialog } = open()
      drag(handle, 100, 300)
      expect(dialog.style.transform).toBe('translateY(200px)')
      expect(dialog.style.transition).toBe('')
      fireEvent(handle, new FakePointer('pointerup', { bubbles: true, clientY: 300 }))
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('without reduced motion it slides away first, then closes', () => {
      vi.useFakeTimers()
      window.matchMedia = media(false) as unknown as typeof window.matchMedia
      const { onClose, handle, dialog } = open()
      drag(handle, 100, 300)
      fireEvent(handle, new FakePointer('pointerup', { bubbles: true, clientY: 300 }))
      expect(dialog.style.transition).toContain('transform')
      expect(onClose).not.toHaveBeenCalled()
      act(() => void vi.advanceTimersByTime(200))
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('a short, slow drag springs back and the sheet stays open; upwards never moves it', () => {
      window.matchMedia = media(false) as unknown as typeof window.matchMedia
      const now = vi.spyOn(performance, 'now')
      let t = 0
      now.mockImplementation(() => (t += 500))
      const { onClose, handle, dialog } = open()
      drag(handle, 100, 140)
      fireEvent(handle, new FakePointer('pointerup', { bubbles: true, clientY: 140 }))
      expect(onClose).not.toHaveBeenCalled()
      expect(dialog.style.transform).toBe('')
      expect(dialog.style.transition).toContain('transform')
      drag(handle, 300, 100)
      expect(dialog.style.transform).toBe('')
      fireEvent(handle, new FakePointer('pointerup', { bubbles: true, clientY: 100 }))
      expect(onClose).not.toHaveBeenCalled()
      now.mockRestore()
    })

    it('a cancelled drag springs back; the close button and Escape still close; no swipe on the desktop dialog', () => {
      window.matchMedia = media(true) as unknown as typeof window.matchMedia
      const { onClose, handle, dialog } = open()
      drag(handle, 100, 400)
      fireEvent(handle, new FakePointer('pointercancel', { bubbles: true, clientY: 400 }))
      expect(onClose).not.toHaveBeenCalled()
      expect(dialog.style.transform).toBe('')
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(onClose).toHaveBeenCalledTimes(1)
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(2)
      cleanup()
      window.matchMedia = media(true, true) as unknown as typeof window.matchMedia
      const desk = open()
      drag(desk.handle, 100, 400)
      fireEvent(desk.handle, new FakePointer('pointerup', { bubbles: true, clientY: 400 }))
      expect(desk.onClose).not.toHaveBeenCalled()
      expect(desk.dialog.style.transform).toBe('')
    })
  })

  it('Toast: an action (Undo) runs once and dismisses the toast', () => {
    const undo = vi.fn()
    function Shower() {
      const toast = useToast()
      return (
        <button type="button" onClick={() => toast({ title: 'Reposted.', action: { label: 'Undo', onClick: undo } })}>
          Repost
        </button>
      )
    }
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Repost' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(undo).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Reposted.')).toBeNull()
  })

  it('Toast: announced politely in one live region, and dismissable', () => {
    vi.useFakeTimers()
    function Shower() {
      const toast = useToast()
      return (
        <button type="button" onClick={() => toast({ title: 'Shared.', body: 'It now appears in your followers’ Home.' })}>
          Share
        </button>
      )
    }
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    )
    const region = screen.getByTestId('toast-region')
    expect(region.getAttribute('aria-live')).toBe('polite')
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    expect(screen.getByRole('status').textContent).toContain('Shared.')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    act(() => {
      vi.advanceTimersByTime(4100)
    })
    expect(screen.queryByRole('status')).toBeNull()
    vi.useRealTimers()
  })

  it('Skeletons have fixed heights, so nothing shifts when content arrives', () => {
    const { container } = render(
      <>
        <Skeleton height={14} width="60%" />
        <SkeletonCard />
      </>,
    )
    for (const s of container.querySelectorAll<HTMLElement>('[data-skeleton]')) expect(s.style.height).toMatch(/^\d+px$/)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy()
  })

  it('Chip: a pill (11px at 700); the Clique chip is seafoam, on the semantic chip tokens (SP-PRODUCT-004A)', () => {
    render(<Chip tone="clique">Clique</Chip>)
    const chip = screen.getByText('Clique')
    expect(chip.classList.contains('rounded-full')).toBe(true)
    expect(chip.classList.contains('text-micro')).toBe(true)
    expect(chip.classList.contains('font-bold')).toBe(true)
    expect(chip.classList.contains('bg-chip-bg')).toBe(true)
    expect(chip.classList.contains('text-accent-2-text')).toBe(true)
  })

  it('small buttons keep a 40px target; primary is cobalt, raised on hover', () => {
    expect(buttonClass('primary', 'sm')).toContain('before:-inset-y-1')
    expect(buttonClass('primary')).toContain('bg-brand-600')
    expect(buttonClass('primary')).toContain('hover:bg-brand-500')
    expect(buttonClass('primary')).toContain('min-h-10')
    // The preview's .btn.ghost: cobalt on the pill tint (seafoam in Cobalt Signature).
    expect(buttonClass('tint')).toContain('bg-sp-secondary-tint')
    expect(buttonClass('tint')).toContain('text-brand-600')
  })
})
