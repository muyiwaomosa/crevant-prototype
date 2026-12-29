import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronRight, EllipsisVertical, MonitorDown, Share, SquarePlus } from 'lucide-react'
import { Sheet } from '../../components/ui'
import { askToInstall, installOffer, installPlace, justInstalled, onInstallChange, openedAsApp, type InstallPlace } from '../../install'
import './install.css'

type Step = { icon?: ReactNode; text: ReactNode }

/** The steps for this browser. Apple gives websites no button for this, so an iPhone or iPad always gets the steps. */
export function installSteps(place: InstallPlace): { note?: string; steps: Step[] } {
  const add: Step = { icon: <SquarePlus />, text: <>Scroll down and tap <b>Add to Home Screen</b>.</> }
  const done: Step = { text: <>Tap <b>Add</b>. Splitpost is now on your home screen.</> }
  const signIn = 'The first time you open it from there, you may need to sign in again.'
  switch (place) {
    case 'ios':
      return { note: signIn, steps: [{ icon: <Share />, text: <>Tap <b>Share</b> in Safari’s bar. If you don’t see it, tap the three dots first.</> }, add, done] }
    case 'ios-browser':
      return { note: signIn, steps: [{ icon: <Share />, text: <>Tap <b>Share</b> next to the web address, or in the browser’s menu.</> }, add, done] }
    case 'in-app':
      return {
        note: 'You’re in another app’s browser, which can’t add Splitpost to your home screen.',
        steps: [
          { icon: <EllipsisVertical />, text: <>Open this app’s menu and choose <b>Open in browser</b>.</> },
          { text: <>In your browser, come back to <b>Settings</b> and tap <b>Add to home screen</b> again.</> },
        ],
      }
    case 'android':
      return {
        steps: [
          { icon: <EllipsisVertical />, text: <>Open your browser’s <b>menu</b>.</> },
          { icon: <SquarePlus />, text: <>Tap <b>Add to Home screen</b> or <b>Install app</b>.</> },
          { text: <>Tap <b>Add</b> or <b>Install</b> to confirm.</> },
        ],
      }
    case 'mac-safari':
      return { note: signIn, steps: [{ icon: <Share />, text: <>In Safari’s menu bar, open <b>File</b>.</> }, { icon: <SquarePlus />, text: <>Choose <b>Add to Dock</b>, then <b>Add</b>.</> }] }
    default:
      return {
        note: 'On your phone, open Splitpost in your browser and come to this same setting.',
        steps: [{ icon: <MonitorDown />, text: <>On this computer, in Chrome or Edge, look for <b>Install</b> at the right of the address bar or in the menu.</> }],
      }
  }
}

/** Settings: put Splitpost on the home screen. Gone once Splitpost is open from there. */
export function InstallSetting() {
  const offer = useSyncExternalStore(onInstallChange, installOffer, () => null)
  const added = useSyncExternalStore(onInstallChange, justInstalled, () => false)
  const [open, setOpen] = useState(false)
  if (openedAsApp()) return null
  const place = installPlace(navigator.userAgent, navigator.maxTouchPoints)
  const { note, steps } = installSteps(place)
  const start = () => {
    if (!offer) return setOpen(true)
    // The browser's own question; if it can't be shown after all, the steps are.
    void askToInstall().catch(() => setOpen(true))
  }
  return (
    <section aria-labelledby="install-title" data-testid="settings-install">
      <h2 id="install-title" className="v8o-lhead">
        Get the app
      </h2>
      {added ? (
        <p className="v8i-row" role="status">
          <img src="/media/brand/app-icon-192.png" alt="" />
          <span className="v8o-row-text">
            <b>Splitpost is on your home screen</b>
            <span>Look for the blue icon</span>
          </span>
        </p>
      ) : (
        <button type="button" className="v8i-row" onClick={start} aria-haspopup={offer ? undefined : 'dialog'} data-testid="install-open">
          <img src="/media/brand/app-icon-192.png" alt="" />
          <span className="v8o-row-text">
            <b>Add to home screen</b>
            <span>Open Splitpost full screen, like an app</span>
          </span>
          <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
        </button>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Add to home screen" testId="install-sheet">
        <div className="v8i">
          <ol>
            {steps.map((s, i) => (
              <li key={i}>
                <span className="v8i-n" aria-hidden="true">
                  {i + 1}
                </span>
                <span>{s.text}</span>
                {s.icon && (
                  <span className="v8i-ic" aria-hidden="true">
                    {s.icon}
                  </span>
                )}
              </li>
            ))}
          </ol>
          {note && <p>{note}</p>}
        </div>
      </Sheet>
    </section>
  )
}
