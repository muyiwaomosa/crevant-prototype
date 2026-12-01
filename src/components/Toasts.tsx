import { useStore } from '../state/store'
import { Toast, ToastRegion } from './ui'

/** The tour's toasts, in the one signature Toast (src/components/ui.tsx). */
export function Toasts() {
  const { toasts, dismissToast } = useStore()
  return (
    <ToastRegion>
      {toasts.map((t) => (
        <Toast key={t.id} tone={t.tone} title={t.title} body={t.body} points={t.points} onDismiss={() => dismissToast(t.id)} />
      ))}
    </ToastRegion>
  )
}
