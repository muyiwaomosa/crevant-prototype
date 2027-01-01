# 24. Consent wording for counsel review

SP-MVP-EXT-001 round 3, stream T. Status: draft for founder and counsel review.
Nothing here is live: every screen below sits behind a switch created OFF
(focus_areas, creator_profiles, observed_summary_consent, goal_discover), and
the member screens for P18 and the focus consent exist today only in the
approved previews (docs branch, previews/index.html) and in the API helpers.

Every consent below is explicit (an unticked box or an Allow button the member
presses; nothing is pre-ticked), recorded with the version id of the wording the
member saw and the time, and withdrawable from Settings at any time. A new
wording needs a new version id; the database stores whatever id the app sends
(format `^[a-z0-9][a-z0-9._-]{2,63}$`) and keeps the history.

## 1. Observed creator summary (P18)

**Where.** Creator profile, the sheet "Summary from your posts" (preview P18),
opened from the creator's own profile settings.

**Exact wording (opt in).**

> **Summary from your posts**
> Made automatically from your last 30 public posts (illustrative). It can be
> wrong, and it never replaces what you told us.
>
> **You choose how it's used**
> [ ] Use it to suggest me to people who'd enjoy my posts
> [ ] Show it on my profile
>
> [Allow] [Not now]
> Off unless you allow it. Individual public posts can still appear in Discover
> by topic, as they do today.

Allow stays disabled until at least one box is ticked.

**Exact wording (when on).**

> **On since today, 3 Dec.** Used to suggest you to people who'd enjoy your
> posts. Shown on your profile. *(only the sentences for the uses allowed)*
> [Save] [Withdraw permission]
> Withdrawing stops all use straight away and deletes the summary. You can allow
> it again later.

**Stored wording ids.** One record per box, in `signals.observed_summary_consents`
(scope, action, wording id, time; history kept):

| Box | Scope | Wording id |
| --- | --- | --- |
| Use it to suggest me to people who'd enjoy my posts | `recommendation_signal` | `observed-signal-v1` (already used by the API tests) |
| Show it on my profile | `public_display` | `observed-display-v1` (proposed) |

**What it permits.** `recommendation_signal`: Discover may use the topics of the
creator's own recent public posts (high sensitivity topics excluded) to suggest
the creator to members with matching interests (`signals.observed_summary_allowed`,
read by stream D). `public_display`: the summary may be shown on the creator's
public profile. Neither reaches ads, rewards or insights.

**How to withdraw.** Withdraw permission (both scopes), or untick one box and
Save (that scope only). `app_set_observed_summary_consent(scope, false)` always
works, whatever the switch, and takes effect on the next read. Each withdrawal
is on the deletion register (`creator_signals`), so a backup restore cannot
bring the opt in back (docs/RECOVERY.md).

**Questions for counsel.**
1. The summary is computed on read and never stored, so "deletes the summary" is
   true in effect (nothing remains to delete) but could be read as a deletion
   action. Keep, or say "stops all use straight away; nothing is kept"?
2. Is "(illustrative)" right on a live screen, or only in the preview?
3. Cultural communities is an elevated (not high) topic, so it can appear in an
   opted in creator's summary and in the topics Discover uses. Should it be
   treated as high (never in a summary), given it can suggest ethnic or national
   origin? (Founder decision, see the review batches doc, T-B03.)
4. Is one wording id per box enough, or should the sheet carry a single id
   covering both boxes?

## 2. Sensitive focus areas (relationships and family, money, health, faith and purpose)

**Where.** (The onboarding step was taken out on Dec 31, 2026.) The Discover settings
page "What matters to you", under any group of choices in a high sensitivity
life area, shown only once the member picks something in that area.

**Exact wording (each area).**

> [ ] Use my {relationship and family | money | health | faith and purpose}
> choices to personalize my Discover.
> Private to me, never used for ads. I can withdraw this in Settings.
> **Not saved until ticked.**

Settings note: "Relationships, money, health and faith choices need your consent
first, and you can withdraw it here at any time."

**Stored wording id.** `focus-consent-{area}-v1`, one per life area: proposed
`focus-consent-relationships-v1`, `focus-consent-finances-v1`,
`focus-consent-health-v1` (used in the API tests), `focus-consent-purpose-faith-v1`.
Recorded in `focus.member_consents` (member, life area, wording id, granted at,
ended at and why). Consenting again to newer wording supersedes the earlier
record, which is kept.

**What it permits.** Storing the member's choices in that life area and using
them to rank Discover for that member only. Choices in the area are refused
(`consent_required`) until the box is ticked. Never used for ads, never shown to
anyone else, never inferred from posts.

**How to withdraw.** Untick in Settings, or "Clear all" (which also removes
priorities). `app_withdraw_focus_consent` ends the consent and deletes every
choice under that life area at once; the deleted choices are on the deletion
register (`focus_areas`), so a backup restore cannot bring them back.

**Questions for counsel.**
1. Is "personalize my Discover" specific enough as a purpose statement for
   special category data (health, religion), or should it say "to choose which
   posts Discover shows me"?
2. "Not saved until ticked" is shown only while unticked. Enough, or should the
   screen also say what is lost if the member never ticks?
3. Is one consent per life area right, or should health be separate per choice?

## 3. Cultural community and other high sensitivity aspirations under an everyday life area (new in round 3)

**Where.** The same "What matters to you?" step and settings page, under
Community, when the member picks "Connect with my cultural community"
(`goal.community.belonging.culture`, high sensitivity). Community itself is an
everyday area, so round 2 asked for no consent; 20270112000000 adds a trigger
that refuses any high sensitivity choice without an active consent to its life
area, whatever that area's own tier.

**Proposed wording.** Same pattern as section 2:

> [ ] Use my cultural community choice to personalize my Discover.
> Private to me, never used for ads. I can withdraw this in Settings.
> **Not saved until ticked.**

**Stored wording id.** `focus-consent-community-v1` (proposed), recorded against
the Community life area (`dim.community`).

**What it permits / how to withdraw.** As section 2. Withdrawing deletes every
Community choice, not only the cultural one, because consent is held per life
area. The app should say so, or ask for consent only for the cultural choice.

**Questions for counsel.**
1. Withdrawing consent for one sensitive choice removes all Community choices.
   Acceptable with a clear note, or must consent be per choice here?
2. The wording does not name ethnic or national origin. Should it?

## 4. Discover: "Use my activity to improve Discover" (behavioural, P9)

**Where.** Settings, "Your activity in Discover" (live wording in
`src/app/discoverSettings.tsx`, unchanged in round 2).

**Exact wording.**

> [switch] Use my activity to improve Discover
> Discover also uses the topics of posts you saved, commented on or reposted in
> the last 30 days. Turn this off to use only the interests you choose. It never
> uses your likes, views, watch time or points.
> What Discover has learned: {topics | Nothing yet}
> Health, faith and family topics are never learned from your activity. Nobody
> else sees this.
> [Reset what Discover has learned]

**Stored wording id.** None today. `discover.member_settings` keeps
`behavioural` and `behavioural_since` only. Gap: if counsel treats this as a
consent, it needs a wording id column and history like P18 (a new migration).

**What it permits.** Using the topics of the member's own saves, comments and
reposts since turning it on, at most three standard topics, never health, faith
or family, for that member's Discover only. Default off.

**How to withdraw.** Turn the switch off (stops use at once) or Reset. From
20270112000000 turning it off is on the deletion register (`discover_settings`)
so a restore cannot turn it back on, and the setting is in the member's own
access copy (`app_my_personalisation_copy`).

**Questions for counsel.**
1. Is this a consent (needs a recorded wording version) or a preference?
2. The live copy predates round 2's "default off"; confirm the wording still fits.

## 5. Creator background: faith and values, personal experience of a sensitive subject

**Where.** Creator profile, "Your background" (preview options: Professional
experience, Personal experience, Formal education, Research and reading, Faith
and values, Hobbies and creativity, Everyday life).

**Wording.** Not yet written: the previews show the options only. The database
already refuses (`consent_required`) Faith and values, and Personal experience
of an elevated or high subject, without a consent wording id, and stores each
item private by default.

**Proposed wording.** "[ ] Keep this on my creator profile. It's private unless I
choose to show it, and never used for ads. I can remove it at any time."
Wording id `creator-background-v1` (proposed).

**Questions for counsel.** Is a creator's statement of their own faith background
special category data that needs this consent, and is the proposed wording
enough?

## 6. Consents already live (unchanged, listed for completeness)

| Screen | Wording id | Withdraw |
| --- | --- | --- |
| Registration policy acceptance | `policies-v1` | Not withdrawable (terms); account deletion |
| Policy update | `reaccept-v1` | As above |
| 18+ confirmation | `adult-v2` | Not withdrawable |
| Public post previews | `previews-v2` | Settings, at any time |
