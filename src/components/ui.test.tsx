// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Card, Chip, Sheet, Skeleton, SkeletonCard, ToastProvider, buttonClass, useToast } from './ui'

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
    expect(screen.getByTestId('sheet-grabber').className).toContain('bg-hairline')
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

  it('Chip: a pill (11px at 700); the Clique chip is seafoam', () => {
    render(<Chip tone="clique">Clique</Chip>)
    const chip = screen.getByText('Clique')
    expect(chip.classList.contains('rounded-full')).toBe(true)
    expect(chip.classList.contains('text-micro')).toBe(true)
    expect(chip.classList.contains('font-bold')).toBe(true)
    expect(chip.classList.contains('bg-sp-secondary-tint')).toBe(true)
    expect(chip.classList.contains('text-sp-secondary-text')).toBe(true)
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
