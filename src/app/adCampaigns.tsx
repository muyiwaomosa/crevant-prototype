import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, PageHeader, useToast } from '../components/ui'
import { Field, Message, Spinner } from '../public/auth/AuthUi'
import { messageFor, type AdAdvertiser, type AdCampaign, type AdCampaignDraft, type AdCampaigns } from './api'
import { useAppApi } from './AppApiContext'
import { useFeedbackAccess } from './feedback'
import { count, day, Note, PERIODS, Section, TD, TH } from './adTestResults'
import { isAdAddress } from './testAds'

/**
 * Control Center, Ad campaigns (docs/AD-TEST.md; 20270204000000): the businesses in the test ads, each ad's words, picture and
 * address, which are on, and how each did on Home and on Discover. Nobody pays or is paid. The database refuses to turn on an ad
 * for a real business without its permission, and never shows one to a member who hasn't accepted notice 1.9.
 */

/** Control Center's way in: only once the database has the campaigns. */
export function AdCampaignsLink() {
  const api = useAppApi()
  const [there, setThere] = useState(false)
  useEffect(() => {
    let live = true
    api.founderAdCampaigns?.(7).then(
      (r) => live && setThere(r != null),
      () => {},
    )
    return () => {
      live = false
    }
  }, [api])
  if (!there) return null
  return (
    <Link to="/app/control/ad-campaigns" className="rounded-full bg-brand-50 px-3 py-1.5 text-brand-800">
      Ad campaigns
    </Link>
  )
}

export function AdCampaignsPage() {
  const { founder } = useFeedbackAccess()
  if (!founder) return <Message tone="info">Only the founder can see this.</Message>
  return <Campaigns />
}

type Run = (what: () => Promise<unknown>, done: string) => Promise<boolean>

function Campaigns() {
  const api = useAppApi()
  const toast = useToast()
  const [days, setDays] = useState<number>(30)
  const [r, setR] = useState<AdCampaigns | null | undefined>(undefined)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  /** The one form that is open: a campaign, a new one, or an advertiser. */
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      setR((await api.founderAdCampaigns?.(days)) ?? null)
      setError(null)
    } catch (e) {
      setError(e)
    }
  }, [api, days])
  useEffect(() => {
    void load()
  }, [load])
  const run: Run = async (what, done) => {
    if (busy) return false
    setBusy(true)
    let ok = false
    try {
      await what()
      ok = true
      setOpen(null)
      toast({ tone: 'success', title: done })
      await load()
    } catch (e) {
      toast({ tone: 'danger', title: "That couldn't be saved", body: messageFor(e) })
    }
    setBusy(false)
    return ok
  }
  const form = { busy, run, close: () => setOpen(null) }
  return (
    <div className="space-y-4" data-testid="ad-campaigns">
      <PageHeader title="Ad campaigns" subtitle="Which test ads members can be shown. Nobody pays, and nobody is paid." />
      {error !== null && <Message tone="error">{messageFor(error)}</Message>}
      {r === undefined && error === null && <Spinner label="Loading the campaigns…" />}
      {r === null && <Message tone="info">Ad campaigns aren&apos;t ready here yet.</Message>}
      {r && (
        <>
          <Card className="p-5">
            <h2 className="font-display text-lg font-extrabold text-ink-900">Where they show</h2>
            <p className="mt-1 text-body text-ink-700">
              On Home whenever the Test ads switch is on. How often, and the ad free group, are in <Link to="/app/control/ad-test" className="font-semibold text-brand-800 underline">Ad test</Link>.
            </p>
            <div className="mt-3">
              <Toggle label="Also on Discover" note="Only members who accepted Privacy Notice 1.9 see them there." on={r.discover} disabled={busy} change={(on) => void run(() => api.founderAdDiscover!(on), on ? 'Test ads show on Discover' : 'No test ads on Discover')} />
            </div>
          </Card>
          {r.advertisers.map((a) => (
            <Advertiser key={a.id} a={a} r={r} open={open} setOpen={setOpen} {...form} />
          ))}
          {open === 'new-advertiser' ? (
            <Card className="p-5">
              <h2 className="font-display text-lg font-extrabold text-ink-900">New advertiser</h2>
              <AdvertiserForm {...form} />
            </Card>
          ) : (
            <Button variant="secondary" onClick={() => setOpen('new-advertiser')}>
              Add an advertiser
            </Button>
          )}
          <Results r={r} days={days} setDays={setDays} />
        </>
      )}
    </div>
  )
}

function Toggle({ label, note, on, disabled, change }: { label: string; note?: string; on: boolean; disabled: boolean; change: (on: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="min-w-0 text-body text-ink-900">
        <b>{label}</b>
        {note && <span className="block text-meta text-ink-700">{note}</span>}
      </p>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => change(!on)}
        className={`flex h-[30px] w-[50px] flex-none rounded-full p-[3px] ${on ? 'justify-end bg-brand-600' : 'justify-start bg-ink-300'}`}
      >
        <span className="size-6 rounded-full bg-white shadow-[0_1px_2px_rgb(23_47_112/.25)]" />
      </button>
    </div>
  )
}

type FormProps = { busy: boolean; run: Run; close: () => void }

function Advertiser({ a, r, open, setOpen, ...form }: { a: AdAdvertiser; r: AdCampaigns; open: string | null; setOpen: (v: string | null) => void } & FormProps) {
  const api = useAppApi()
  const mine = r.campaigns.filter((c) => c.advertiser === a.id)
  const waits = !a.madeUp && !a.permission
  return (
    <Card className="p-5">
      <div data-testid="ad-advertiser" data-name={a.name}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-lg font-extrabold text-ink-900">{a.name}</h2>
          <button type="button" className="min-h-11 font-semibold text-brand-800 underline" onClick={() => setOpen(`advertiser:${a.id}`)}>
            Edit<span className="sr-only"> {a.name}</span>
          </button>
        </div>
        <p className="text-body text-ink-700">{a.madeUp ? 'Made up' : a.permission ? `Real business. Permission recorded ${day(a.permissionAt!)}: ${a.permission}` : 'Real business. Waiting for its permission, so its ads stay off.'}</p>
        {open === `advertiser:${a.id}` && <AdvertiserForm a={a} {...form} />}
        <ul className="mt-3">
          {mine.map((c) => (
            <li key={c.ad} className="border-t border-hairline py-3" data-testid="ad-campaign" data-ad={c.ad}>
              <div className="flex gap-3">
                {c.imageReady ? <img src={c.copy.image} alt="" className="h-[60px] w-24 flex-none object-cover" /> : <span className="flex h-[60px] w-24 flex-none items-center justify-center bg-ink-100 text-center text-xs text-ink-700">No picture yet</span>}
                <div className="min-w-0 flex-1">
                  <Toggle
                    label={c.headline}
                    note={c.enabled ? 'On' : waits ? 'Off until permission is recorded' : c.imageReady ? 'Off' : 'Off until its picture is added'}
                    on={c.enabled}
                    disabled={form.busy || (!c.enabled && (waits || !c.imageReady))}
                    change={(enabled) => void form.run(() => api.founderAdCampaignSave!({ ...draftOf(c), enabled }), enabled ? 'Ad turned on' : 'Ad turned off')}
                  />
                  <button type="button" className="min-h-11 font-semibold text-brand-800 underline" onClick={() => setOpen(c.ad)}>
                    Edit<span className="sr-only"> {c.headline}</span>
                  </button>
                </div>
              </div>
              {open === c.ad && <CampaignForm r={r} a={a} c={c} {...form} />}
            </li>
          ))}
        </ul>
        {open === `new:${a.id}` ? (
          <CampaignForm r={r} a={a} {...form} />
        ) : (
          <button type="button" className="min-h-11 font-semibold text-brand-800 underline" onClick={() => setOpen(`new:${a.id}`)}>
            Add an ad<span className="sr-only"> for {a.name}</span>
          </button>
        )}
      </div>
    </Card>
  )
}

const draftOf = (c: AdCampaign): AdCampaignDraft => ({ ad: c.ad, advertiser: c.advertiser, headline: c.headline, body: c.body, cta: c.cta, url: c.url, image: c.image, imageAlt: c.imageAlt, video: c.video, enabled: c.enabled })

const Buttons = ({ busy, good, close, children = 'Save' }: { busy: boolean; good: boolean; close: () => void; children?: ReactNode }) => (
  <div className="flex gap-3">
    <Button type="submit" disabled={busy || !good}>
      {children}
    </Button>
    <Button variant="ghost" onClick={close}>
      Cancel
    </Button>
  </div>
)

function AdvertiserForm({ a, busy, run, close }: { a?: AdAdvertiser } & FormProps) {
  const api = useAppApi()
  const [name, setName] = useState(a?.name ?? '')
  const [madeUp, setMadeUp] = useState(a?.madeUp ?? false)
  const [permission, setPermission] = useState(a?.permission ?? '')
  const said = permission.trim()
  const good = name.trim() !== '' && (madeUp || said === '' || said.length >= 10)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (good) void run(() => api.founderAdAdvertiserSave!({ id: a?.id ?? null, name: name.trim(), madeUp, permission: madeUp ? '' : said }), 'Advertiser saved')
  }
  return (
    <form className="mt-3 space-y-3" onSubmit={submit} data-testid="ad-advertiser-form">
      <Field id="adv-name" label="Name, as the business writes it" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      {!a && (
        <label className="flex min-h-11 items-center gap-3 text-body text-ink-900">
          <input type="checkbox" className="size-5" checked={madeUp} onChange={(e) => setMadeUp(e.target.checked)} /> This business is made up
        </label>
      )}
      {!madeUp && (
        <Field
          id="adv-permission"
          label="Its permission"
          hint="Who agreed, when, and to what. Leave it empty until you have it: no ad for a real business can be turned on without it, and clearing it turns them all off."
          maxLength={500}
          value={permission}
          onChange={(e) => setPermission(e.target.value)}
        />
      )}
      <Buttons busy={busy} good={good} close={close} />
    </form>
  )
}

const selectClass = 'mt-1.5 min-h-[50px] w-full border border-ink-200 bg-paper px-3.5 text-base text-ink-900'

const AD_FILE_BYTES = 8 * 1024 * 1024
/** A new file, a file from the ad-creatives bucket, or the one the ad has now. */
function FileChoice({ id, label, hint, value, change, r, video = false }: { id: string; label: string; hint: string; value: string; change: (v: string) => void; r: AdCampaigns; video?: boolean }) {
  const api = useAppApi()
  /** Added just now, so not in the list the page loaded. */
  const [added, setAdded] = useState<string[]>([])
  const [state, setState] = useState<'idle' | 'sending' | { problem: string }>('idle')
  const types = video ? ['video/mp4'] : ['image/jpeg', 'image/png', 'image/webp']
  const pick = async (file: File | undefined) => {
    if (!file || state === 'sending') return
    if (!types.includes(file.type)) return setState({ problem: video ? 'Choose an MP4 video.' : 'Choose a JPEG, PNG or WebP picture.' })
    if (file.size > AD_FILE_BYTES) return setState({ problem: 'That file is over 8 MB. Make it smaller and try again.' })
    setState('sending')
    try {
      const path = await api.founderAdFile!(file)
      setAdded((x) => [...x, path])
      change(path)
      setState('idle')
    } catch (e) {
      setState({ problem: `That couldn't be uploaded. ${messageFor(e)}` })
    }
  }
  const paths = added.concat(r.files.filter((f) => (video ? f.type === 'video/mp4' : /^image\/(jpeg|png|webp)$/.test(f.type ?? ''))).map((f) => f.path))
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-ink-900">
        {label}
      </label>
      <select id={id} className={selectClass} value={value} aria-describedby={`${id}-hint`} onChange={(e) => change(e.target.value)}>
        <option value="">{video ? 'None' : 'Choose a file'}</option>
        {value && !paths.includes(value) && <option value={value}>{value.startsWith('/media/') ? 'The picture it has now' : `${value} (not added yet)`}</option>}
        {paths.map((p) => (
          <option key={p}>{p}</option>
        ))}
      </select>
      <p id={`${id}-hint`} className="mt-1 text-meta text-ink-700">
        {hint}
      </p>
      {api.founderAdFile && (
        <label className="mt-1 inline-flex min-h-11 cursor-pointer items-center font-semibold text-brand-800 underline focus-within:outline focus-within:outline-2">
          {state === 'sending' ? 'Uploading…' : video ? 'Upload a video' : 'Upload a picture'}
          <input type="file" className="sr-only" accept={types.join(',')} disabled={state === 'sending'} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      )}
      <p role="status" className="text-body text-ink-900">
        {typeof state === 'object' ? state.problem : added.includes(value) ? 'Uploaded. Save to use it.' : ''}
      </p>
    </div>
  )
}

function CampaignForm({ r, a, c, busy, run, close }: { r: AdCampaigns; a: AdAdvertiser; c?: AdCampaign } & FormProps) {
  const api = useAppApi()
  const [d, setD] = useState<AdCampaignDraft>(() => (c ? draftOf(c) : { ad: null, advertiser: a.id, headline: '', body: '', cta: '', url: '', image: '', imageAlt: '', video: '', enabled: false }))
  const set = (k: keyof AdCampaignDraft) => (v: string) => setD((x) => ({ ...x, [k]: v }))
  const url = d.url.trim()
  const badUrl = !a.madeUp && url !== '' && !isAdAddress(url)
  const good = [d.headline, d.cta, d.image, d.imageAlt].every((v) => v.trim() !== '') && (a.madeUp || (url !== '' && !badUrl))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (good) void run(() => api.founderAdCampaignSave!({ ...d, url: a.madeUp ? '' : url }), 'Ad saved')
  }
  return (
    <form className="mt-3 space-y-3" onSubmit={submit} data-testid="ad-campaign-form">
      <Field id="adc-headline" label="Headline" maxLength={60} value={d.headline} onChange={(e) => set('headline')(e.target.value)} />
      <Field id="adc-body" label="Supporting message" maxLength={120} value={d.body} onChange={(e) => set('body')(e.target.value)} />
      <Field id="adc-cta" label="Button" maxLength={24} value={d.cta} onChange={(e) => set('cta')(e.target.value)} />
      {!a.madeUp && <Field id="adc-url" label="Web address" hint="Starts with https:// and has nothing after a ? or #, so it can't carry anything about the member." maxLength={200} value={d.url} onChange={(e) => set('url')(e.target.value)} />}
      {badUrl && (
        <p role="alert" className="text-body text-ink-900">
          That address can&apos;t be used. Try one like https://www.example.com/
        </p>
      )}
      <FileChoice id="adc-image" label="Picture" hint="JPEG, PNG or WebP, up to 8 MB. 1600 by 1000 fits best." value={d.image} change={set('image')} r={r} />
      <Field id="adc-alt" label="What the picture shows" hint="Read out to people who can't see it." maxLength={250} value={d.imageAlt} onChange={(e) => set('imageAlt')(e.target.value)} />
      {!a.madeUp && <FileChoice id="adc-video" label="Video" hint="For ads in videos. MP4, up to 8 MB, 1280 by 720, about 15 seconds." value={d.video} change={set('video')} r={r} video />}
      <Buttons busy={busy} good={good} close={close} />
    </form>
  )
}

function Results({ r, days, setDays }: { r: AdCampaigns; days: number; setDays: (d: number) => void }) {
  const label = (ad: string) => {
    const c = r.campaigns.find((x) => x.ad === ad)
    return c ? `${c.name}: ${c.headline}` : ad
  }
  const pct = (n: number, of: number) => (of > 0 ? `${((100 * n) / of).toFixed(1)}%` : 'None yet')
  const rows = [...r.results].sort((a, b) => b.clicks / (b.viewed || 1) - a.clicks / (a.viewed || 1))
  return (
    <Section title="Which ad does best" testId="ad-campaign-results">
      <div role="group" aria-label="Period" className="mt-3 flex gap-2">
        {PERIODS.map((p) => (
          <button key={p} type="button" aria-pressed={p === days} onClick={() => setDays(p)} className={`min-h-11 px-4 text-sm font-semibold ${p === days ? 'bg-accent text-on-accent' : 'bg-paper text-ink-700'}`}>
            {p} days
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-body text-ink-700">Each ad shows here once at least 10 members have had it in view in one place, so nobody can be picked out.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="mt-3 w-full text-body text-ink-900">
            <caption className="sr-only">Each ad on Home and on Discover, the highest click rate first</caption>
            <thead>
              <tr className="text-left text-meta text-ink-700">
                <TH first>Ad</TH>
                <TH>In view</TH>
                <TH>Clicks</TH>
                <TH>CTR</TH>
                <TH>Hid</TH>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((x) => (
                <tr key={`${x.ad}:${x.place}`} className="border-t border-hairline">
                  <th scope="row" className="py-2 text-left font-normal">
                    {label(x.ad)}
                    <span className="block text-meta text-ink-700">{`${x.place === 'home' ? 'Home' : 'Discover'}, ${count(x.members)} members, ${x.members > 0 ? (x.viewed / x.members).toFixed(1) : '0'} times each`}</span>
                  </th>
                  <TD>{count(x.viewed)}</TD>
                  <TD>{count(x.clicks)}</TD>
                  <TD>{pct(x.clicks, x.viewed)}</TD>
                  <TD>{pct(x.hidden, x.viewed)}</TD>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Note>Members are those who had it in view, and how often each did. Your own visits and testers are never counted.</Note>
    </Section>
  )
}
