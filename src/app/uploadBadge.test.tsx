// @vitest-environment jsdom
// Founder decision (Dec 17, 2026): the Splitpost logo badge is the upload indicator. It is the same progressbar the slim
// line was (name, values, data-indeterminate), so assistive technology hears the same thing.
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { UploadBadge } from './uploadBadge'

afterEach(() => cleanup())

describe('UploadBadge', () => {
  it('with a measured value: a named progressbar whose ring fills and whose two halves close at 100%', () => {
    const { rerender } = render(<UploadBadge value={0.3} label="Uploading your video" />)
    const bar = screen.getByRole('progressbar', { name: 'Uploading your video' })
    expect(bar.getAttribute('aria-valuenow')).toBe('30')
    expect(bar.getAttribute('aria-valuemin')).toBe('0')
    expect(bar.getAttribute('aria-valuemax')).toBe('100')
    expect(bar.dataset.indeterminate).toBe('false')
    const offset = (v: string | null) => Number(v)
    const ring = () => bar.querySelector('circle[stroke-dashoffset]')!
    const at30 = offset(ring().getAttribute('stroke-dashoffset'))
    const halves = () => [...bar.querySelectorAll('svg > g')].map((g) => g.getAttribute('transform'))
    expect(halves()).toEqual(['translate(0 -2.1)', 'translate(0 2.1)'])
    rerender(<UploadBadge value={1} label="Uploading your video" />)
    expect(bar.getAttribute('aria-valuenow')).toBe('100')
    expect(offset(ring().getAttribute('stroke-dashoffset'))).toBeLessThan(at30)
    expect(offset(ring().getAttribute('stroke-dashoffset'))).toBe(0)
    expect(halves()).toEqual(['translate(0 0)', 'translate(0 0)'])
    // Out of range values are held to 0 to 100.
    rerender(<UploadBadge value={1.7} label="Uploading your video" />)
    expect(bar.getAttribute('aria-valuenow')).toBe('100')
  })

  it('without one: indeterminate, with no values and no number of its own', () => {
    render(<UploadBadge value={null} label="Uploading your profile picture…" testId="picture-progress" />)
    const bar = screen.getByTestId('picture-progress')
    expect(bar.getAttribute('role')).toBe('progressbar')
    expect(bar.dataset.indeterminate).toBe('true')
    expect(bar.hasAttribute('aria-valuenow')).toBe(false)
    expect(bar.textContent).toBe('')
  })

  it('each badge has its own clip paths, so two on one page never share them', () => {
    render(
      <>
        <UploadBadge value={0.5} label="One" />
        <UploadBadge value={0.5} label="Two" testId="two" />
      </>,
    )
    const ids = [...document.querySelectorAll('clipPath')].map((c) => c.id)
    expect(new Set(ids).size).toBe(4)
  })
})
