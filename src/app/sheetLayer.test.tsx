// @vitest-environment jsdom
// Run #25 (A3 mobile): a sheet opened from a menu is drawn in its own top
// layer, outside the menu. A menu that closes on outside taps must treat a tap
// or Escape inside that sheet as the sheet's, or the menu would close and take
// the sheet with it.
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Sheet } from '../components/ui'
import { OverflowMenu } from './components'

afterEach(cleanup)

function ReportItem() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Report
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Report this post">
        <button type="button">Send report</button>
      </Sheet>
    </>
  )
}

describe('a sheet opened from a post menu (its own layer)', () => {
  it('stays open on a tap inside it, and the menu closes on a tap outside both', () => {
    render(
      <div>
        <p>Elsewhere on the page</p>
        <OverflowMenu label="More options for this post">
          <ReportItem />
        </OverflowMenu>
      </div>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'More options for this post' }))
    fireEvent.click(screen.getByRole('button', { name: 'Report' }))
    const send = screen.getByRole('button', { name: 'Send report' })
    fireEvent.mouseDown(send)
    expect(screen.getByRole('dialog', { name: 'Report this post' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send report' })).toBe(send)
    // Escape is the sheet's: it closes the sheet, and the menu stays.
    fireEvent.keyDown(send, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Report' })).toBeTruthy()
    // A tap outside the menu (no sheet open) still closes it.
    fireEvent.mouseDown(screen.getByText('Elsewhere on the page'))
    expect(screen.queryByRole('button', { name: 'Report' })).toBeNull()
  })
})
