// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { Modal } from './ui'

afterEach(cleanup)

// The parent passes an inline onClose, so every re-render hands Modal a new
// function. Focus must not jump back to the dialog when that happens.
function Harness({ onClosed }: { onClosed: () => void }) {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      <Modal
        open={open}
        onClose={() => {
          onClosed()
          setOpen(false)
        }}
        title="Editor"
      >
        <button onClick={() => setCount((c) => c + 1)}>bump {count}</button>
      </Modal>
    </>
  )
}

describe('Modal focus', () => {
  it('keeps focus on a control inside while the parent re-renders with a new onClose', () => {
    const onClosed = vi.fn()
    render(<Harness onClosed={onClosed} />)
    const opener = screen.getByRole('button', { name: 'open' })
    opener.focus()
    fireEvent.click(opener)

    // Focuses the dialog once on open.
    expect(document.activeElement).toBe(screen.getByRole('dialog'))

    const bump = screen.getByRole('button', { name: /bump/ })
    bump.focus()
    fireEvent.click(bump)
    fireEvent.click(bump)
    expect(screen.getByRole('button', { name: 'bump 2' })).toBe(bump)
    expect(document.activeElement).toBe(bump)

    // Escape still calls the latest onClose, and focus returns to the opener once.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClosed).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})
