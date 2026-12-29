// TEST ONLY (never deployed): phone notifications on top of the premium scenario (?sp=premium), with &push=1: the switch
// is on and app_push_state answers available. The choices are kept in this page only; nothing is sent anywhere.
import type { AppApi, Features, PushState } from '../../../src/app/api'

export function withPush(api: Partial<AppApi>): Partial<AppApi> {
  if (new URLSearchParams(window.location.search).get('push') !== '1') return api
  const features = api.features!
  let endpoint: string | null = null
  const state: Omit<PushState, 'thisDevice'> = {
    // The public key of RFC 8291's example: valid, and nobody's.
    publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
    choices: { reactions: true, comments: true, mentions: true, likes: true, follows: true, posts: false, quietHours: true, showWords: true },
  }
  return {
    ...api,
    features: async () => ({ ...((await features()) as Features), pushNotifications: true }),
    pushState: async (e) => ({ ...state, thisDevice: e !== null && e === endpoint }),
    savePush: async (c) => void (state.choices = { ...state.choices, ...c }),
    addPushDevice: async (d) => void (endpoint = d.endpoint),
    removePushDevice: async (e) => void (endpoint = endpoint === e ? null : endpoint),
  }
}
