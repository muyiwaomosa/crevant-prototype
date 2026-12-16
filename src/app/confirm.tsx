import clsx from 'clsx'
import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { Sheet, buttonClass } from '../components/ui'
import { messageFor } from './api'

/**
 * SP-PRODUCT-004 v1.1, "Delete in place": the confirmation for an action someone started appears in their
 * current view, never further down the page. A bottom sheet on phones and a centred dialog from 900px (Sheet),
 * so it needs no scrolling however long the post or wherever the feed is. The page underneath does not move:
 * Cancel puts focus back where it was (returnFocus, or the element focused before) without scrolling.
 *
 * One submission at a time: the confirm button is disabled while it runs and a second tap is ignored even
 * before the re-render. A failure keeps the sheet open with the reason, so the member can try again.
 */
export function ConfirmSheet({
  open,
  title,
  description,
  confirmLabel,
  busyLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onClose,
  returnFocus,
  testId = 'confirm-sheet',
  children,
}: {
  open: boolean
  title: string
  description?: ReactNode
  confirmLabel: string
  /** Shown on the confirm button while it runs ("Deleting…"). */
  busyLabel: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  /** Runs the action. Resolve when it is done; throw to keep the sheet open with the error. */
  onConfirm: () => Promise<void>
  onClose: () => void
  /** Where focus goes after Cancel, when the element that opened the sheet is gone (a menu that closed). */
  returnFocus?: RefObject<HTMLElement | null>
  testId?: string
  children?: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const running = useRef(false)

  function cancel() {
    if (running.current) return
    setError(null)
    onClose()
    const target = returnFocus?.current
    if (target) requestAnimationFrame(() => target.isConnected && target.focus({ preventScroll: true }))
  }

  async function confirm() {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
      running.current = false
      setBusy(false)
      onClose()
    } catch (e) {
      running.current = false
      setBusy(false)
      setError(e)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={cancel}
      title={title}
      description={description}
      testId={testId}
      footer={
        <div className="flex flex-col gap-2 desk:flex-row-reverse desk:justify-start">
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={busy}
            aria-disabled={busy}
            className={clsx(buttonClass(tone), 'h-12 w-full desk:w-auto')}
            data-testid={`${testId}-confirm`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
          <button type="button" onClick={cancel} disabled={busy} className={clsx(buttonClass('secondary'), 'h-12 w-full desk:w-auto')} data-testid={`${testId}-cancel`}>
            {cancelLabel}
          </button>
        </div>
      }
    >
      {children}
      {error !== null && (
        <p role="alert" className="text-meta font-semibold text-danger" data-testid={`${testId}-error`}>
          {messageFor(error)} Try again.
        </p>
      )}
    </Sheet>
  )
}
