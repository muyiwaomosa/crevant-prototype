import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, Ellipsis, EllipsisVertical, Menu, MonitorDown, Share, SquarePlus } from 'lucide-react'
import { Sheet } from '../../components/ui'
import { deviceWord, type InstallPlace } from '../../install'
import './install.css'

/**
 * Putting Splitpost on the home screen, step by step, in the words this browser uses. Each step shows the button to look
 * for; `also` gives the other name an earlier or later version of the same browser has for it.
 *
 * The words, as their makers give them (read December 2026):
 *   Safari 27, iPhone  the Page Menu (lines, left of the web address), Share, View More, Add to Home Screen, Add (Apple; a phone)
 *   Safari 26, iPhone  the three dots right of the web address, then the same
 *   Chrome on iPhone   Share, right of the web address at the top, then the same (a phone)
 *   Chrome on Android  "Install and create shortcut" (earlier: "Add to Home screen"), then Install or Create shortcut
 *   Edge on Android    "Add to phone", then Install or Create shortcut (earlier: "Install app")
 *   Samsung Internet   Add page to, Home screen, Add
 *   Firefox on Android "Install" (or "Add to Home Screen")
 *   Chrome on computer Cast, save, and share, "Install page as app" (Create shortcut only makes a bookmark)
 *   Edge on computer   More tools, Apps, "Install this site as an app"
 */
type Step = { text: ReactNode; also?: ReactNode; pic: ReactNode }
type Arrow = 'down-left' | 'down-right' | 'down' | 'up-right'
export type Guide = { steps: Step[]; note?: string; arrow?: Arrow; copy?: string }

/** A row of the browser's own menu, as it looks there: the one to tap is ringed, one to leave alone is faded. */
function Row({ children, icon, off = false }: { children: ReactNode; icon?: ReactNode; off?: boolean }) {
  return (
    <span className="v8i-row-pic" data-off={off || undefined}>
      {children}
      {icon}
    </span>
  )
}
/** The browser's bar with the button to tap ringed. */
const Bar = ({ icon, middle = false }: { icon: ReactNode; middle?: boolean }) => (
  <span className="v8i-bar-pic" data-middle={middle || undefined}>
    <i />
    <span>{icon}</span>
    {middle && <i />}
  </span>
)
/** Safari 27's bar: its Page Menu is the lines at the left of the web address. */
const PageMenuBar = () => (
  <span className="v8i-bar-pic" data-left>
    <span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M3 6h18M3 12h18M3 18h12" />
      </svg>
    </span>
    <i />
  </span>
)
const Confirm = ({ word }: { word: string }) => (
  <span className="v8i-add-pic">
    <img src="/media/brand/app-icon-192.png" alt="" />
    <span>{word}</span>
  </span>
)
const InstallNotShortcut = () => (
  <>
    <Row>Install</Row>
    <Row off>Create shortcut</Row>
  </>
)

const SIGN_IN = 'The first time you open it from there, you may need to sign in again.'
const addToHome: Step = {
  text: <>Scroll down and tap <b>Add to Home Screen</b></>,
  also: <>Not in the list? Tap <b>View More</b> or <b>Edit Actions</b>.</>,
  pic: <Row icon={<SquarePlus />}>Add to Home Screen</Row>,
}
/** The share sheet of iOS 26 and later opens short: the rest of its list is behind View More. */
const moreThenHome: Step = {
  text: <>Tap <b>View More</b>, then <b>Add to Home Screen</b></>,
  also: <>No View More? Scroll down the list.</>,
  pic: <><Row icon={<ChevronDown />}>View More</Row><Row icon={<SquarePlus />}>Add to Home Screen</Row></>,
}
const openAsApp: Step = { text: <>Leave <b>Open as Web App</b> on and tap <b>Add</b></>, pic: <Confirm word="Add" /> }
const tapAdd: Step = { text: <>Tap <b>Add</b></>, pic: <Confirm word="Add" /> }
const pickInstall: Step = {
  text: <>Choose <b>Install</b>, not Create shortcut</>,
  also: <>Asked only to <b>Add</b>? Tap that.</>,
  pic: <InstallNotShortcut />,
}

export function installGuide(place: InstallPlace): Guide {
  switch (place) {
    case 'ios':
      return {
        note: SIGN_IN,
        arrow: 'down-left',
        steps: [
          { text: <>Tap the <b>lines</b> to the left of the web address, then <b>Share</b></>, also: <>See the Share button already? Tap it.</>, pic: <><PageMenuBar /><Row icon={<Share />}>Share</Row></> },
          moreThenHome,
          openAsApp,
        ],
      }
    case 'ios-26':
      return {
        note: SIGN_IN,
        arrow: 'down-right',
        steps: [
          { text: <>Tap the <b>three dots</b> to the right of the web address, then <b>Share</b></>, also: <>See the Share button already? Tap it.</>, pic: <><Bar icon={<Ellipsis />} /><Row icon={<Share />}>Share</Row></> },
          moreThenHome,
          openAsApp,
        ],
      }
    case 'ios-old':
      return { note: SIGN_IN, arrow: 'down', steps: [{ text: <>Tap <b>Share</b> at the bottom of Safari</>, pic: <Bar middle icon={<Share />} /> }, addToHome, tapAdd] }
    case 'ipad':
      return { note: SIGN_IN, steps: [{ text: <>Tap <b>Share</b> at the top of Safari</>, pic: <Bar icon={<Share />} /> }, addToHome, tapAdd] }
    case 'ios-chrome':
      return {
        note: SIGN_IN,
        arrow: 'up-right',
        steps: [{ text: <>Tap <b>Share</b> beside the web address</>, also: <>Don’t see it? Tap the three dots, then Share.</>, pic: <Bar icon={<Share />} /> }, moreThenHome, tapAdd],
      }
    case 'ios-browser':
      return { note: SIGN_IN, steps: [{ text: <>Open your browser’s menu and tap <b>Share</b></>, pic: <Row icon={<Share />}>Share</Row> }, moreThenHome, tapAdd] }
    case 'chrome':
      return {
        arrow: 'up-right',
        steps: [
          { text: <>Tap the <b>three dots</b></>, pic: <Bar icon={<EllipsisVertical />} /> },
          { text: <>Tap <b>Install and create shortcut</b></>, also: <>It may say <b>Add to Home screen</b> or <b>Install app</b>.</>, pic: <Row>Install and create shortcut</Row> },
          pickInstall,
        ],
      }
    case 'edge':
      return {
        steps: [
          { text: <>Open Edge’s <b>menu</b></>, also: <>Three dots, or three lines.</>, pic: <Bar icon={<Ellipsis />} /> },
          { text: <>Tap <b>Add to phone</b></>, also: <>It may say <b>Install app</b>.</>, pic: <Row>Add to phone</Row> },
          pickInstall,
        ],
      }
    case 'samsung':
      return {
        arrow: 'down-right',
        steps: [
          { text: <>Tap the <b>menu</b> (three lines)</>, pic: <Bar icon={<Menu />} /> },
          { text: <>Tap <b>Add page to</b>, then <b>Home screen</b></>, pic: <><Row>Add page to</Row><Row>Home screen</Row></> },
          { text: <>Tap <b>Add</b></>, also: <>It may say <b>Install</b>.</>, pic: <Confirm word="Add" /> },
        ],
      }
    case 'firefox':
      return {
        steps: [
          { text: <>Tap the <b>three dots</b></>, pic: <Bar icon={<EllipsisVertical />} /> },
          { text: <>Tap <b>Install</b></>, also: <>It may say <b>Add to Home Screen</b>.</>, pic: <Row>Install</Row> },
          { text: <>Tap <b>Add</b> to confirm</>, also: <>It may say <b>Add automatically</b>.</>, pic: <Confirm word="Add" /> },
        ],
      }
    case 'android':
      return {
        steps: [
          { text: <>Open your browser’s <b>menu</b></>, pic: <Bar icon={<EllipsisVertical />} /> },
          { text: <>Look for <b>Install</b> or <b>Add to Home screen</b></>, pic: <><Row>Install app</Row><Row>Add to Home screen</Row></> },
          pickInstall,
        ],
      }
    case 'in-app-ios':
    case 'in-app-android': {
      const browser = place === 'in-app-ios' ? 'Safari' : 'Chrome'
      return {
        copy: browser,
        note: 'You’re inside another app, which can’t put Splitpost on your phone.',
        steps: [
          { text: <>Open <b>{browser}</b> and paste the link</>, pic: <Row>Paste</Row> },
          { text: <>Go to <b>Settings</b>, then <b>Put Splitpost on your phone</b></>, pic: <img className="v8i-app-pic" src="/media/brand/app-icon-192.png" alt="" /> },
        ],
      }
    }
    case 'mac-safari':
      return { note: SIGN_IN, steps: [{ text: <>In the menu bar, open <b>File</b></>, pic: <Row>File</Row> }, { text: <>Choose <b>Add to Dock</b>, then <b>Add</b></>, pic: <Row>Add to Dock…</Row> }] }
    case 'desktop-chrome':
      return {
        steps: [
          { text: <>Click the <b>three dots</b>, then <b>Cast, save, and share</b></>, also: <>It may say <b>Save and share</b>.</>, pic: <><Bar icon={<EllipsisVertical />} /><Row>Cast, save, and share</Row></> },
          { text: <>Choose <b>Install page as app</b>, not Create shortcut</>, also: <>It may say <b>Install Splitpost</b>.</>, pic: <><Row>Install page as app</Row><Row off>Create shortcut</Row></> },
          { text: <>Click <b>Install</b></>, pic: <Confirm word="Install" /> },
        ],
      }
    case 'desktop-edge':
      return {
        steps: [
          { text: <>Click the <b>three dots</b>, then <b>More tools</b>, then <b>Apps</b></>, pic: <><Bar icon={<Ellipsis />} /><Row>Apps</Row></> },
          { text: <>Choose <b>Install this site as an app</b></>, also: <>It may say <b>Install Splitpost</b>.</>, pic: <Row>Install this site as an app</Row> },
          { text: <>Click <b>Install</b></>, pic: <Confirm word="Install" /> },
        ],
      }
    default:
      return { steps: [{ text: <>Open Splitpost in <b>Chrome</b> or <b>Edge</b> and come back to this setting. On your phone, use its own browser.</>, pic: <MonitorDown /> }] }
  }
}

/** The address to paste in the phone's own browser. */
const LINK = () => `${window.location.origin}/app`

function CopyLink({ browser }: { browser: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(LINK())
      setState('done')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <button type="button" className="v8i-copy" onClick={() => void copy()} data-testid="install-copy">
        {state === 'done' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {state === 'done' ? 'Link copied' : 'Copy link'}
      </button>
      <p role="status" className="v8i-said">
        {state === 'done' ? `Now open ${browser} and paste it.` : state === 'failed' ? <>Couldn’t copy it here. In {browser}, go to <b>{LINK().replace(/^https?:\/\//, '')}</b></> : null}
      </p>
    </>
  )
}

export function InstallGuide({ open, onClose, place }: { open: boolean; onClose: () => void; place: InstallPlace }) {
  const { steps, note, arrow, copy } = installGuide(place)
  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={copy ? `Open it in ${copy} first` : `Put it on your ${deviceWord(place)}`}
        testId="install-sheet"
        footer={
          arrow && arrow !== 'up-right' ? (
            <p className="v8i-point" data-at={arrow}>
              <span>Start down here</span>
              <ArrowDown aria-hidden="true" />
            </p>
          ) : undefined
        }
      >
        {/* Reachable by keyboard: on a short screen the steps scroll. */}
        <div className="v8i" role="group" aria-label="Steps" tabIndex={0}>
          {copy && note && <p>{note}</p>}
          {copy && <CopyLink browser={copy} />}
          <ol>
            {steps.map((s, i) => (
              <li key={i}>
                <span className="v8i-n" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="v8i-t">
                  <span>{s.text}</span>
                  {s.also && <small>{s.also}</small>}
                </span>
                {/* What to look for, drawn; the words beside it already say it. */}
                <span className="v8i-pic" aria-hidden="true">
                  {s.pic}
                </span>
              </li>
            ))}
          </ol>
          {!copy && note && <p>{note}</p>}
        </div>
      </Sheet>
      {open &&
        arrow === 'up-right' &&
        createPortal(
          <span className="v8i-up" aria-hidden="true" data-testid="install-arrow">
            Start up here
            <ArrowUp />
          </span>,
          document.body,
        )}
    </>
  )
}
