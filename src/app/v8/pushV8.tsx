import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, Check, ChevronRight } from 'lucide-react'
import { Sheet, useToast } from '../../components/ui'
import { deviceWord, installPlace, openedAsApp, type InstallPlace } from '../../install'
import { keepPush, onPublished, onPushOpen, pushAnswered, pushBlocked, pushEndpoint, pushSupport, putOffPush, shouldOfferPush, turnOffPush, turnOnPush, type PushServer } from '../../push'
import { useAppApi, useMyProfile } from '../AppApiContext'
import { messageFor, type AppApi, type PushChoices, type PushState } from '../api'
import { useDesignV3On } from '../designV2'
import { useFeaturesState } from '../onboarding'
import { Spinner } from '../../public/auth/AuthUi'
import { InstallGuide } from './installGuide'
import { V8BackBar } from './otherShared'
import './push.css'

/**
 * Phone notifications (design_v3, push_notifications): the offer once a post is up, the row in Settings and its page
 * (founder approval of the screens, Dec 29, 2026). Nothing here shows until the switch is on and the database says this
 * member can have them (app_push_state). docs/PUSH-NOTIFICATIONS.md.
 */
const place = () => installPlace(navigator.userAgent, navigator.maxTouchPoints)
const serverOf = (api: AppApi): PushServer => ({
  add: (d, zone) => api.addPushDevice!(d, zone),
  remove: (endpoint) => api.removePushDevice!(endpoint),
})
/** The switch is on and this app can speak to it. */
function usePushOn(): boolean {
  const api = useAppApi()
  const v3 = useDesignV3On()
  return useFeaturesState()?.pushNotifications === true && v3 && !!api.pushState && !!api.savePush && !!api.addPushDevice && !!api.removePushDevice
}

/** This member's notifications: null when they can't have them, undefined while it is being read. */
function usePush() {
  const api = useAppApi()
  const on = usePushOn()
  const [state, setState] = useState<PushState | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const load = useCallback(async () => {
    if (!on) return setState(null)
    try {
      const endpoint = await pushEndpoint()
      const s = await api.pushState!(endpoint)
      // The address alone is not enough: the device has to allow them still.
      setState(s && { ...s, thisDevice: s.thisDevice && endpoint !== null && Notification.permission === 'granted' })
    } catch (e) {
      setError(e)
      setState(null)
    }
  }, [api, on])
  useEffect(() => {
    void load()
    // Back from the phone's own settings: look again.
    const again = () => document.visibilityState === 'visible' && void load()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [load])
  return { state, setState, error, load }
}

/** In the members area, on every page: keeps a turned on device working, opens tapped notifications, makes the one offer. */
export function PushMoments() {
  const api = useAppApi()
  const on = usePushOn()
  const { profile } = useMyProfile()
  const navigate = useNavigate()
  const toast = useToast()
  const [offer, setOffer] = useState<{ publicKey: string; how: 'ready' | 'install' } | null>(null)
  const [guide, setGuide] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => onPushOpen(navigate), [navigate])
  useEffect(() => {
    if (on) void keepPush(profile.id, () => api.pushState!(null), serverOf(api)).catch(() => {})
  }, [api, on, profile.id])
  useEffect(() => {
    if (!on) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let gone = false
    const ask = async () => {
      const how = pushSupport()
      if (how === 'none' || pushBlocked() || !shouldOfferPush()) return
      const s = await api.pushState!(await pushEndpoint()).catch(() => null)
      // Never over another sheet: the next post is another chance.
      if (gone || !s || s.thisDevice || document.querySelector('[role="dialog"]')) return
      setOffer({ publicKey: s.publicKey, how })
    }
    // A moment to see the post is up first.
    const off = onPublished(() => {
      clearTimeout(timer)
      timer = setTimeout(() => void ask(), 1200)
    })
    return () => {
      gone = true
      clearTimeout(timer)
      off()
    }
  }, [api, on])
  const later = () => {
    putOffPush()
    setOffer(null)
  }
  const yes = async () => {
    if (!offer || busy) return
    if (offer.how === 'install') {
      later()
      return setGuide(true)
    }
    setBusy(true)
    try {
      const answer = await turnOnPush(offer.publicKey, serverOf(api), profile.id)
      if (answer === 'dismissed') putOffPush()
      else pushAnswered()
      toast(
        answer === 'on'
          ? { tone: 'success', title: 'Notifications are on', body: 'Choose which ones in Settings.' }
          : { tone: 'info', title: 'Notifications are off', body: 'You can turn them on in Settings.' },
      )
    } catch (e) {
      putOffPush()
      toast({ tone: 'danger', title: "Notifications couldn't be turned on", body: messageFor(e) })
    }
    setBusy(false)
    setOffer(null)
  }
  const install = offer?.how === 'install'
  return (
    <>
      <Sheet
        open={offer !== null}
        onClose={later}
        testId="push-ask"
        title="Know when someone reacts"
        above={
          <p className="v8n-up">
            <Check aria-hidden="true" strokeWidth={3.4} />
            Your post is up
          </p>
        }
        description={
          install
            ? `On ${deviceWord(place()) === 'iPad' ? 'iPad' : 'iPhone'}, notifications only work once Splitpost is on your home screen. It's quick, and we'll show you each step.`
            : 'Get a notification when people react, comment or mention you. You choose which ones.'
        }
      >
        <div className="v8n-ask">
          {/* An example, drawn; the words above say it. */}
          <div className="v8n-sample" aria-hidden={install ? undefined : 'true'}>
            <img src="/media/brand/app-icon-192.png" alt="" />
            <span>
              <b>{install ? `Put Splitpost on your ${deviceWord(place())}` : 'Theo reacted to your post'}</b>
              <span>{install ? 'Then open it from there and turn on notifications' : 'Tap to watch the reaction'}</span>
            </span>
          </div>
          <button type="button" className="v8n-yes" onClick={() => void yes()} disabled={busy} data-testid="push-ask-yes">
            {install ? 'Show me how' : busy ? 'Turning on…' : 'Turn on notifications'}
          </button>
          <button type="button" className="v8n-no" onClick={later} disabled={busy} data-testid="push-ask-later">
            Not now
          </button>
          {!install && <p>Change this any time in Settings.</p>}
        </div>
      </Sheet>
      <InstallGuide open={guide} onClose={() => setGuide(false)} place={place()} />
    </>
  )
}

/** Settings: the way in. Nothing while notifications can't be had. */
export function PushSetting() {
  const { state } = usePush()
  if (!state) return null
  return (
    <section aria-labelledby="push-title" data-testid="settings-push">
      <h2 id="push-title" className="v8o-lhead">
        Notifications
      </h2>
      <Link to="/app/settings/notifications" className="v8n-link">
        <span className="v8n-bell">
          <Bell aria-hidden="true" />
        </span>
        <span className="v8o-row-text">
          <b>What you hear about</b>
          <span>{pushBlocked() ? `Blocked on this ${deviceWord(place())}` : state.thisDevice ? `On, on this ${deviceWord(place())}` : `Off on this ${deviceWord(place())}`}</span>
        </span>
        <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
      </Link>
    </section>
  )
}

function Switch({ title, detail, on, onChange, disabled, testId }: { title: string; detail?: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean; testId: string }) {
  const id = useId()
  return (
    <label className="v8o-row v8n-row">
      <span className="v8o-row-text">
        <b id={id}>{title}</b>
        {detail && <span id={`${id}d`}>{detail}</span>}
      </span>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-labelledby={id} aria-describedby={detail ? `${id}d` : undefined} data-testid={testId} />
    </label>
  )
}
function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="v8o-lhead">
        {title}
      </h2>
      <div className="v8n-box">{children}</div>
    </section>
  )
}

/** How to allow them again, in this device's own settings. Nobody but its owner can. */
function unblockSteps(p: InstallPlace, app: boolean): { where: string; steps: string[] } {
  if (p === 'ipad' || p === 'in-app-ios' || p.startsWith('ios'))
    return { where: `in your ${p === 'ipad' ? 'iPad' : 'iPhone'}'s own settings`, steps: ['Open Settings, then Notifications', 'Tap Splitpost', 'Turn on Allow Notifications'] }
  if (p === 'mac-safari') return { where: "in Safari's own settings", steps: ['Open the Safari menu, then Settings', 'Choose Websites, then Notifications', 'Next to splitpost.ca, choose Allow'] }
  if (onDesktop(p)) return { where: "in your browser's own settings", steps: ['Click the icon just left of the web address', 'Find Notifications and choose Allow', 'Reload the page'] }
  if (app) return { where: "in your phone's own settings", steps: ['On your home screen, touch and hold the Splitpost icon', 'Tap App info (or the small i), then Notifications', 'Turn on notifications'] }
  return { where: "in your browser's own settings", steps: ['Tap the icon just left of the web address', 'Tap Permissions, then Notifications', 'Allow them, then come back here'] }
}
const onDesktop = (p: InstallPlace) => p.startsWith('desktop')

/** /app/settings/notifications: this device, then what comes right away, what comes once a day, and peace and privacy. */
export function PushSettingsPage({ fallback }: { fallback: ReactNode }) {
  const api = useAppApi()
  const { profile } = useMyProfile()
  const { state, setState, error: loadError, load } = usePush()
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [guide, setGuide] = useState(false)
  if (state === undefined) return <Spinner label="Loading your notifications…" />
  if (!state && !loadError) return <>{fallback}</>
  const where = place()
  const support = pushSupport()
  const blocked = pushBlocked()
  const device = async (on: boolean) => {
    if (busy || !state) return
    setBusy(true)
    setError(null)
    try {
      if (on) await turnOnPush(state.publicKey, serverOf(api), profile.id)
      else await turnOffPush(serverOf(api))
      pushAnswered()
    } catch (e) {
      setError(e)
    }
    await load()
    setBusy(false)
  }
  const choose = async (c: Partial<PushChoices>) => {
    if (!state) return
    const before = state.choices
    setError(null)
    setState((s) => s && { ...s, choices: { ...s.choices, ...c } })
    try {
      await api.savePush!(c)
    } catch (e) {
      const back = Object.fromEntries(Object.keys(c).map((k) => [k, before[k as keyof PushChoices]])) as Partial<PushChoices>
      setState((s) => s && { ...s, choices: { ...s.choices, ...back } })
      setError(e)
    }
  }
  const row = (key: keyof PushChoices, title: string, detail?: string) => (
    <Switch title={title} detail={detail} on={state!.choices[key]} disabled={blocked} onChange={(v) => void choose({ [key]: v })} testId={`push-${key}`} />
  )
  const help = unblockSteps(where, openedAsApp())
  return (
    <div className="v8o-settings v8n" data-v8-page="settings-notifications" data-testid="push-settings">
      <V8BackBar parent="/app/settings" title="Notifications" testId="v8-push-bar" />
      <h1 className="sr-only">Notifications</h1>
      {(error ?? loadError) !== null && (
        <p role="alert" className="v8n-error">
          {messageFor(error ?? loadError)}
        </p>
      )}
      {state && (
        <>
          {blocked ? (
            <section className="v8n-blocked" aria-labelledby="push-blocked" data-testid="push-blocked">
              <h2 id="push-blocked">Your {deviceWord(where)} is blocking notifications</h2>
              <p>Only you can turn them back on, {help.where}:</p>
              <ol>
                {help.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </section>
          ) : support === 'ready' ? (
            <div className="v8n-box v8n-first">
              <Switch title={`Notifications on this ${deviceWord(where)}`} on={state.thisDevice} disabled={busy} onChange={(v) => void device(v)} testId="push-device" />
            </div>
          ) : support === 'install' ? (
            <button type="button" className="v8n-link v8n-first" onClick={() => setGuide(true)} aria-haspopup="dialog" data-testid="push-install">
              <img src="/media/brand/app-icon-192.png" alt="" />
              <span className="v8o-row-text">
                <b>Put Splitpost on your {deviceWord(where)} first</b>
                <span>Then open it from there and turn on notifications</span>
              </span>
              <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
            </button>
          ) : (
            <p className="v8n-note">This browser can't show notifications. Open Splitpost in another one, or on your phone, to turn them on.</p>
          )}
          <Group title="Right away">
            {row('reactions', 'Reactions', 'Someone reacts to your post on video')}
            {row('comments', 'Comments and replies')}
            {row('mentions', 'Mentions')}
          </Group>
          <Group title="Once a day, together">
            {row('likes', 'Likes and reposts')}
            {row('follows', 'New followers')}
            {row('posts', 'New posts from people you follow')}
          </Group>
          <Group title="Peace and privacy">
            {row('quietHours', 'Quiet hours', '10:00 pm to 8:00 am. They wait in Activity.')}
            {row('showWords', 'Show names and words', 'Off: your lock screen only says “New on Splitpost”')}
          </Group>
          <p className="v8n-note">These choices apply on every device where you turn notifications on.</p>
        </>
      )}
      <InstallGuide open={guide} onClose={() => setGuide(false)} place={where} />
    </div>
  )
}
