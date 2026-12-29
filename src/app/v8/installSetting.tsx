import { useEffect, useState, useSyncExternalStore } from 'react'
import { ChevronRight } from 'lucide-react'
import { askToInstall, deviceWord, installDone, installOffer, installPlace, justInstalled, onComputer, onInstallChange, openedAsApp, putOffInstall, shouldOfferInstall } from '../../install'
import { useDesignV3On } from '../designV2'
import { InstallGuide } from './installGuide'
import './install.css'

/** The browser's own question where it offers one, else the guide in this browser's words. */
function useInstall(onEnd?: (added: boolean) => void) {
  const offer = useSyncExternalStore(onInstallChange, installOffer, () => null)
  const added = useSyncExternalStore(onInstallChange, justInstalled, () => false)
  const [open, setOpen] = useState(false)
  const place = installPlace(navigator.userAgent, navigator.maxTouchPoints)
  const start = () => {
    if (!offer) return setOpen(true)
    // If the browser's question can't be shown after all, the guide is.
    askToInstall().then(
      (answer) => onEnd?.(answer === 'accepted'),
      () => setOpen(true),
    )
  }
  const guide = (
    <InstallGuide
      open={open}
      onClose={() => {
        setOpen(false)
        onEnd?.(false)
      }}
      place={place}
    />
  )
  return { added, start, guide, place, asks: offer !== null }
}

/** Settings: put Splitpost on the home screen. Gone once Splitpost is open from there. */
export function InstallSetting() {
  const { added, start, guide, place, asks } = useInstall()
  if (openedAsApp()) return null
  const where = deviceWord(place)
  return (
    <section aria-labelledby="install-title" data-testid="settings-install">
      <h2 id="install-title" className="v8o-lhead">
        Get the app
      </h2>
      {added ? (
        <p className="v8i-row" role="status">
          <img src="/media/brand/app-icon-192.png" alt="" />
          <span className="v8o-row-text">
            <b>Splitpost is on your {where}</b>
            <span>Look for the blue icon</span>
          </span>
        </p>
      ) : (
        <button type="button" className="v8i-row" onClick={start} aria-haspopup={asks ? undefined : 'dialog'} data-testid="install-open">
          <img src="/media/brand/app-icon-192.png" alt="" />
          <span className="v8o-row-text">
            <b>Put Splitpost on your {where}</b>
            <span>Open it full screen, like any other app</span>
          </span>
          <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
        </button>
      )}
      {guide}
    </section>
  )
}

/** Home, design_v3, phones and tablets: the offer between Your Clique and the first post, from the first visit. */
export function InstallCard() {
  const v3 = useDesignV3On()
  const [show, setShow] = useState(false)
  const end = (added: boolean) => {
    if (added) installDone()
    else putOffInstall()
    setShow(false)
  }
  const { added, start, guide, place } = useInstall(end)
  useEffect(() => {
    if (!v3 || onComputer(place)) return
    if (openedAsApp()) return
    setShow(shouldOfferInstall())
  }, [v3, place])
  if (!show || added) return null
  return (
    <section className="v8i-card" aria-labelledby="install-card-title" data-testid="install-card">
      <img src="/media/brand/app-icon-192.png" alt="" />
      <div>
        <h2 id="install-card-title">Put Splitpost on your {deviceWord(place)}</h2>
        <p>No app store needed. It opens full screen, like any other app.</p>
        <button type="button" className="v8i-yes" onClick={start} data-testid="install-card-add">
          Add it
        </button>
        <button type="button" className="v8i-no" onClick={() => end(false)} data-testid="install-card-later">
          Not now
        </button>
      </div>
      {guide}
    </section>
  )
}
