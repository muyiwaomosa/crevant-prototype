import { setThemeChoice, useThemeChoice, useThemeChosen, type ThemeChoice } from '../theme'
import './other.css'

/**
 * v8 redesign (design_v3): Settings, Appearance (O31). Light (the default skin) and Dark as two small previews, then
 * Match device, which the app has today, as a third choice. Native radio buttons in one group, so keyboards and screen
 * readers get the same "Theme" group as before; the choice stays on this device only (theme.ts).
 */
export function V8Appearance() {
  const choice = useThemeChoice()
  const chosen = useThemeChosen()
  const current: ThemeChoice = !chosen ? 'light' : choice
  const pick = (c: ThemeChoice) => setThemeChoice(c, { explicit: true })
  return (
    <section aria-labelledby="appearance-title" className="v8o-appear" data-testid="settings-appearance">
      <h2 id="appearance-title" className="v8o-lhead">
        Appearance
      </h2>
      <fieldset className="v8o-appear-set">
        <legend className="sr-only">Theme</legend>
        <div className="v8o-appear-grid">
          {(['light', 'dark'] as const).map((c) => (
            <label key={c} className="v8o-appear-opt" data-on={current === c ? '' : undefined}>
              <span className="v8o-mini" data-skin={c} aria-hidden="true">
                <i data-part="bar" />
                <i data-part="a" />
                <i data-part="pill" />
                <i data-part="b" />
              </span>
              <span className="v8o-appear-pick">
                <input type="radio" name="theme" value={c} checked={current === c} onChange={() => pick(c)} data-testid={`theme-${c}`} />
                {c === 'light' ? 'Light' : 'Dark'}
              </span>
            </label>
          ))}
        </div>
        <p className="v8o-appear-note">Light uses bold Splitpost colours. Dark gives every post a colour from its own photo.</p>
        <label className="v8o-row v8o-appear-device">
          <span className="v8o-row-text">
            <b>Match device</b>
            <span>Light or dark, as your device is set</span>
          </span>
          <input type="radio" name="theme" value="system" checked={current === 'system'} onChange={() => pick('system')} data-testid="theme-system" />
        </label>
      </fieldset>
      <p className="v8o-appear-note">Saved on this device. Text size follows your device&apos;s setting.</p>
    </section>
  )
}
