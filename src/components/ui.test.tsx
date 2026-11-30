// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Card, Chip, Sheet, Skeleton, SkeletonCard, ToastProvider, buttonClass, useToast } from './ui'

afterEach(cleanup)

describe('Cobalt Signature primitives (SP-UX-001 6.2 to 6.5)', () => {
  it('Card: radius 22, the one card shadow and a warm hairline', () => {
    render(<Card className="p-4">Hello</Card>)
    const card = screen.getByText('Hello')
    for (const c of ['rounded-card', 'shadow-card', 'ring-1', 'ring-hairline', 'bg-card', 'p-4']) expect(card.classList.contains(c)).toBe(true)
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
    // A bottom sheet on phones that rises (not with reduced motion), a centred dialog from 640px.
    expect(dialog.className).toContain('rounded-t-card')
    expect(dialog.className).toContain('sm:rounded-card')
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

  it('Chip: radius 10; the Clique chip is seafoam', () => {
    render(<Chip tone="clique">Clique</Chip>)
    const chip = screen.getByText('Clique')
    expect(chip.classList.contains('rounded-input')).toBe(true)
    expect(chip.classList.contains('bg-sp-secondary-tint')).toBe(true)
    expect(chip.classList.contains('text-sp-secondary-text')).toBe(true)
  })

  it('small buttons keep a 40px target; primary is cobalt, raised on hover', () => {
    expect(buttonClass('primary', 'sm')).toContain('before:-inset-y-1')
    expect(buttonClass('primary')).toContain('bg-brand-600')
    expect(buttonClass('primary')).toContain('hover:bg-brand-500')
    expect(buttonClass('tint')).toContain('bg-brand-50')
  })
})
