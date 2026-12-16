// @vitest-environment jsdom
// SP-PRODUCT-004 v1.1, "Delete in place": the confirmation opens in view, runs once however many taps,
// stays open with the reason when the action fails (so the member can retry), and Cancel changes nothing.
import { useRef, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmSheet } from './confirm'

afterEach(cleanup)

function Harness({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)}>
        Delete
      </button>
      <ConfirmSheet
        open={open}
        title="Delete post?"
        description="This will permanently remove your post from Splitpost. This action cannot be undone."
        confirmLabel="Delete post"
        busyLabel="Deleting…"
        onConfirm={onConfirm}
        onClose={() => setOpen(false)}
        returnFocus={opener}
        testId="delete-post"
      />
    </>
  )
}

describe('ConfirmSheet', () => {
  it('opens as a dialog with the full wording, and Cancel closes it without running the action', async () => {
    const onConfirm = vi.fn(async () => undefined)
    render(<Harness onConfirm={onConfirm} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete post?' })
    expect(dialog.textContent).toContain('This action cannot be undone.')
    fireEvent.click(screen.getByTestId('delete-post-cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('runs the action once, even when tapped twice before it finishes', async () => {
    let finish: () => void = () => undefined
    const onConfirm = vi.fn(() => new Promise<void>((r) => (finish = r)))
    render(<Harness onConfirm={onConfirm} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const confirm = screen.getByTestId('delete-post-confirm')
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(confirm.textContent).toBe('Deleting…')
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    await act(async () => finish())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('stays open with the reason when the action fails, and a retry can succeed', async () => {
    const onConfirm = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined)
    render(<Harness onConfirm={onConfirm} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(screen.getByTestId('delete-post-confirm'))
    expect(await screen.findByTestId('delete-post-error')).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Delete post?' })).toBeTruthy()
    fireEvent.click(screen.getByTestId('delete-post-confirm'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(onConfirm).toHaveBeenCalledTimes(2)
  })
})
