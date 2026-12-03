# 09. Privacy, governance and risk (SP-MVP-EXT-001)

Status: **proposal for founder review, December 3, 2026.** Nothing here is approved, built, published or legally reviewed. It does not change any policy, switch, database or Production setting. Proposed policy wording is in [policy-drafts/](policy-drafts/README.md), every file marked DRAFT.

Scope: the privacy, safety and governance side of the MVP scope extension (source: [SP-MVP-EXT-001-source.md](SP-MVP-EXT-001-source.md), sections 04 to 09, especially PS-01 to PS-04, CI-02 to CI-06, DI-05 and EC-01 to EC-03). Loyalty economics, the taxonomy itself, the AI adapter and Discover ranking are covered in their own documents; this one only sets the privacy and safety rules they must follow.

## Summary for the founder

1. **The new data is the most sensitive Splitpost would ever hold.** Today Splitpost knows what people post and who they follow. With this scope it would also know that a named member is in debt, has marriage problems, struggles with sleep or stress, or is looking for faith. That is "sensitive information" under Canadian privacy law and the Quebec law. It needs stronger rules than anything built so far.
2. **The design is simple: keep it in its own locked box.** A separate private schema, readable only by the member through their own functions, never by creators, ads, other members or per-member founder screens. Founder reporting only in suppressed totals. No free text. No behaviour-based guessing of sensitive areas. Deleting is immediate and real.
3. **Two existing gaps should be fixed whatever is decided** (section 1.3): members' declared interests, including Health & wellness, Faith & Spirituality and Family & parenting, are shown to every other member today, and another member can list everyone who declared one of them; and contextual ad matching treats only faith and wellness as sensitive, not family.
4. **In a 25-member invited pilot, "aggregated" goal reporting barely exists.** The founder personally knows most members. A count of "5 members seeking debt help" among 25 people the founder invited is close to identifying. Recommendation: founder sees only the eight broad areas in the pilot, with suppression; creators see nothing about members' focus areas in the pilot.
5. **Call them "focus areas", not "goals".** "Goals" already means creator qualification goals in the Rewards Rules and the Privacy Notice. Two meanings of one word in member-facing text is a recipe for confusion and for wrong consent.
6. **Express consent for four sensitive areas** (Health, Finances, Purpose & Faith, Relationships), asked once per area at the moment a member first picks it, never pre-ticked, withdrawable.
7. **AI classification only ever sees post content**, never who wrote it, who read it, or anyone's focus areas. It needs a provider that does not train on the content, keeps it briefly or not at all, and signs a data processing agreement. Sending posts to an AI provider outside Canada is a new disclosure that the Terms and Privacy Notice must state before it starts.
8. **Policy changes**: Privacy Notice, Terms, Community Standards, Rewards Rules, the Constitution draft and a new creator guide all need changes (drafts provided). Recommendation: fold them into the pending 1.1 Privacy Notice and 1.2 Rules drafts so members re-accept once, not twice.
9. **Creator Intelligence (CR-01 to CR-12, section 15):** content fields public by default, person fields (including faith and personal experience, with express consent) private by default; nothing labelled verified or expert; the AI-made creator summary is not stored and is shown publicly only by the creator's choice; impact feedback anonymous at 10 or more; the opportunities card uses platform-wide, non-sensitive demand only, from 100 members, editorial in the pilot (this revises P5).
10. **Engineering can start now** on everything in this document without any founder decision, as long as it stays behind a switch and seeds no sensitive catalogue rows until decision P1 is made. Production activation needs the checklist in section (e).

## 1. What exists today (verified in the code)

### 1.1 Privacy and governance machinery

| Area | What the code does today | Source |
|---|---|---|
| Access model | Every private table has RLS enabled and **no grants** to `anon` or `authenticated`; members reach data only through `security definer` functions that call `social.current_member()` and return only what that member may see. This is stricter than row-level "owner only" policies, because nothing can be read from the table directly at all | e.g. `20261123000000_profile_details.sql:89-93` |
| Interests | `social.member_topics`, at most 5 of 17 fixed topics (`social.topics`), including `wellness` (Health & wellness), `faith` (Faith & Spirituality) and `family` (Family & parenting) | `20261123000000_profile_details.sql:38-85` |
| Post topic | One optional topic per post, chosen by the author; posts without a topic are left out of Discover | `20261202000000_content.sql:32-37` |
| Discover affinity (M6) | Built, switch `discover_affinity` OFF. Learns up to 3 topics from saves, meaningful comments and reposts in 30 days, with an allowlist that **never** infers wellness, faith or family. Member can turn it off and reset. Default for the member setting is **on** | `20261231900000_discover_affinity.sql:1-50, 92-105` |
| Ads matching | Advertising OFF. When on: a declared commercial preference first (`ads.preferences`), then the post's topic if not sensitive (contextual), then non-personalized. "Never uses content interests." Sensitive commercial categories blocked by `ads.category_is_sensitive` (health, religion, dating, debt, credit and more) and a table constraint | `20261208000000_advertising.sql:10-35`; `20261226000000_ads_multi_category.sql:46-69`; `20261231920000_ads_lifecycle.sql:113-120` |
| Sensitive content topics for ads | `ads.topic_is_sensitive` returns true only for `faith` and `wellness` | `20261208000000_advertising.sql:77-84` |
| Ad observations | `ads.impressions` keeps member, post, creator and match per served ad; member set to null on account deletion; never deleted | `20261208000000_advertising.sql:184-227` |
| Thresholds | View counts and Post Insights shown only at 5 or more unique viewers; Post Connection Score at 5 or more contributors; advertiser reports withhold groups under 10 | `20261231600000_viewer_counts_switch.sql:60`; `20261231910000_post_connection_score.sql:222-261`; `docs/INTELLIGENCE.md` |
| Founder intelligence | Aggregates for most views; integrity patterns (`app_founder_pilot_patterns`) **name members** (usernames) for review, by design, observation only | `20261231800000_pilot_caps_config.sql:1297-1383` |
| Privacy requests | `ops.member_requests` (access, correction, deletion), events append-only. An **access request is answered manually by the founder**, who compiles the data | `20261212000000_privacy_and_switches.sql:215-330` |
| Account deletion | `app_founder_delete_member`: forfeits unsettled simulated points, deletes `auth.users`; everything keyed to the member cascades; ledger and impressions keep rows without the member | `20261212000000_privacy_and_switches.sql:360-405` |
| Deletion register | Ids and times of deleted **accounts, posts and comments** only; written in the same transaction; drained to Edge Function logs (7 days); kept 30 days; used to re-apply deletions after a backup restore | `20261216000000_deletion_register.sql` |
| Audit trails | Append-only event tables for **changes** (switches, member access, moderation, requests, policy requirements). **No read-access logging exists anywhere** | `grep "create table ops.*events"` over migrations |
| Separation checks | Catalog checks forbid functions from mixing data, for example no function reads both Support Intent and simulated money, feedback is read only by its own functions, Discover reads no likes, views or points | `supabase/tests/001_schema_separation.sql`, `011_feedback.sql`, `026_intelligence.sql`, `058_discover_affinity.sql` |
| Adults only | Self-declared 18+ and age of majority (`adult-v2`), recorded in `ops.age_attestations`; no ID check (residual risk U4 accepted Nov 29) | `docs/LEGAL-GOVERNANCE.md` section 7 |
| AI | **No AI code or provider exists** in `src` or `supabase/functions` | repository search |
| Direct messages | **Do not exist** (a placeholder decision of Dec 2) | sp-ux-002 STATUS |

### 1.2 Policies in force and pending

| Document | In force (published at registration) | Pending draft |
|---|---|---|
| Member Privacy Notice | 1.0-interim (Nov 29) | 1.1-interim DRAFT (Dec 1, sp-ux-002 branch): covers, view counts, Reposts list, Discover affinity with opt-out and reset, rewards pilot evaluation |
| Rewards Rules | 1.1-interim | 1.2 DRAFT (sp-ux-002 branch): pilot rules |
| Terms of Service, Community Standards | 1.0-interim | none |
| Constitution | not part of early access; v0.1 draft only | none |

The interim policies are founder-approved, labelled "not reviewed by legal counsel", and `docs/LEGAL-GOVERNANCE.md` section 3 lists the triggers for a reassessment. This scope **is** such a trigger: it introduces sensitive information, a new processor (AI) and new cross-border transfers.

### 1.3 Gaps found that matter regardless of this scope

| # | Gap | Why it matters | Recommended fix (proposal) |
|---|---|---|---|
| G1 | Declared interests are shown to every signed-in member on profiles, in people search and in creator suggestions, **including Health & wellness, Faith & Spirituality and Family & parenting** (`app_discover_people`, `app_suggested_creators`, `20261231000000_discovery_corrections.sql:70-115`, `20261211000000_unified_onboarding.sql:120-150`) | Anyone can filter people search by `p_topic = 'faith'` and get a list of members who declared faith. The notice says profiles and interests are visible, so it is disclosed, but a filterable list of people by a sensitive interest goes further than most members would expect | Hide sensitive interests from other members by default (show only to the member), and refuse a sensitive topic as a people-search filter. Small, independent change |
| G2 | `ads.topic_is_sensitive` covers faith and wellness, not family | Contextual ads next to parenting content would link a member to family status in `ads.impressions` | Add `family` now; when the new taxonomy exists, contextual ads must use an allowlist of non-sensitive topics, never a blocklist |
| G3 | The word "goals" already means creator qualification goals (Rewards Rules 6; Privacy Notice 2 "Connection Points and goals") | Member-facing confusion; consent given to the wrong thing | Use "focus areas" for the new data |
| G4 | Discover affinity default is **on** | Quebec's private sector Act (as amended by Law 25) is understood to require technology that profiles a person to be **off by default** and the person informed (NOT VERIFIED, see section 2) | Default to off when the switch is turned on, at least for Quebec members; simplest is off for everyone |
| G5 | Access requests are compiled by the founder by hand | With focus areas, the founder would have to read a member's sensitive selections to answer | Self-service: the member sees and downloads their own focus areas in Settings, so access requests never require the founder to open them |
| G6 | The deletion register does not cover anything except accounts, posts and comments | A member who removes a focus area could see it come back after a backup restore (7-day window) | Section 4.3 |

## 2. Jurisdiction assumptions (checked against the repository)

What the repository establishes: operator 1000859123 ONTARIO INC. in Ontario; database and files in Canada (`ca-central-1`); Edge Functions may run outside Canada; Vercel and Resend in the United States; **no residency restriction** on members (founder decision, Nov 29), with jurisdiction points checked per invitee (`docs/LEGAL-GOVERNANCE.md` section 7).

| Law | Applies when | What it is understood to require for this scope | Status |
|---|---|---|---|
| PIPEDA (federal) | All members (Ontario has no general private sector privacy law) | Meaningful consent; **express consent for sensitive information** (health, financial, religious beliefs and similar are generally treated as sensitive in OPC guidance); purpose limitation; safeguards proportionate to sensitivity; openness about transfers to processors outside Canada; access and correction within 30 days; breach records 24 months | Breach rules verified Nov 29; consent and sensitivity points understood from OPC guidance, **not verified here** |
| Quebec private sector Act (Law 25) | Quebec residents | Express consent for sensitive information; **highest privacy settings by default**; informing a person about technology that identifies, locates or profiles them and having it off by default; a privacy impact assessment before communicating information outside Quebec and before a project to acquire or develop an information system involving personal information; a named person in charge of personal information; French versions of contracts of adhesion | **NOT VERIFIED** (legisquebec refused automated access on Nov 29) |
| Alberta PIPA, BC PIPA | Alberta, BC residents | Close to PIPEDA; Alberta breach notification | Understood, not verified |
| EU or UK GDPR | Any member living there | Health, religion, and data revealing sex life or sexual orientation (which a "Dating" focus area may) are **special category** data needing explicit consent; transfer rules; a representative | Understood, not verified |
| Competition Act (misleading representations) | Marketing and in-app claims | Claims about outcomes ("become who you want to be"), expertise, or point value must not be misleading | Understood |
| AI-specific law | | No federal private sector AI statute is in force as understood (the proposed AIDA lapsed); OPC principles for generative AI are guidance | Understood, not verified |
| Ontario consumer protection (points) | If points ever gain value | Rules on reward points expiry and gift cards are understood to exist in Ontario and Quebec; relevant only once redemption is real | Understood, **verify before any marketplace** |

**Working assumption:** design to the stricter of PIPEDA and Law 25 for everyone. That is simpler than per-province behaviour, and the difference in build cost is small (consent per sensitive area, privacy by default, assessment before transfer).

## 3. Design: private focus areas

### 3.1 Naming

| Internal | Member-facing |
|---|---|
| `needs` schema; "member needs" | **Focus areas** ("What you're focusing on") |
| dimension, domain, challenge, outcome | Area, topic, "what's hard right now", "what you'd like" |
| priority | "Most important to me right now" |

### 3.2 Storage (proposal, no migration in this task)

A **new private schema `needs`**, separate from `social`, so separation checks can name it as a whole.

| Table | Holds | Personal? |
|---|---|---|
| `needs.catalog` | The Human Needs Matrix: stable id, parent id, level (dimension, domain, challenge, outcome), label, synonyms, **sensitivity tier** (`standard` or `sensitive`), active flag, version | No (reference data) |
| `needs.topic_map` | Versioned many-to-many from catalog ids to content topic ids | No |
| `needs.member_selections` | member id, catalog id, `is_priority` boolean, `updated_at` | **Yes, sensitive** |
| `needs.member_consents` | member id, sensitive dimension id, consent wording version, granted at, withdrawn at | Yes |
| `needs.discover_dismissals` | member id, dismissed post or creator id, reason from a fixed list, dismissed at | Yes (low) |

Rules for every `needs` table holding member data:

1. `member_id` references `public.profiles (id) on delete cascade`.
2. RLS enabled, `revoke all ... from public, anon, authenticated`, the existing repository pattern. Row-level "owner only" policies are added as defence in depth, but with no grants nothing can reach the table directly.
3. Read and write only through `security definer` functions that use `social.current_member()` and touch the caller's own rows: `app_my_focus_areas()`, `app_set_focus_areas(ids, priorities)`, `app_grant_focus_consent(dimension, wording_version)`, `app_withdraw_focus_consent(dimension)`, `app_clear_focus_areas()`, `app_export_my_focus_areas()`.
4. **No function returns another member's focus areas**, for any role, including the founder. Founder aggregates go through one function with suppression (section 10).
5. A new catalog check (in the style of `001_schema_separation.sql` and `011_feedback.sql`) fails the build if any function outside an explicit allowlist reads `needs.member_selections`, and specifically if any function in the `ads` schema, any creator-facing insights function, `app_member_details`, `app_discover_people`, `app_suggested_creators` or any classification function references the `needs` schema.
6. No history table of changes. Only `updated_at`. A removed selection is a hard delete.
7. The setters are rate limited with the existing `social.content_rate_check` pattern.

**Honest limit:** the operator (anyone using the Supabase SQL Editor or a service key) bypasses all of this. That is true of every table today. Controls for that path are in section 11.

### 3.3 Interests stay where they are

General interests (ON-03) reuse `social.member_topics`, which already exists and is part of the public profile. They are not focus areas. Fix G1 so sensitive interests are not shown to others. Do not merge interests into the `needs` schema: interests are deliberately public-ish and low sensitivity; mixing them would either expose focus areas or hide interests members chose to show.

## 4. Optional disclosure, editing and deletion

### 4.1 Optional, never forced

* Onboarding can be completed with no focus areas (ON-04). "Skip" and "Not now" are equal in visual weight to "Continue".
* Sensitive areas are never preselected and never suggested from behaviour.
* No self-rating, severity, frequency, diagnosis or "how bad is it" question. Ever, in the MVP.
* No focus area is ever shown on a profile, post, comment, Clique view or creator view. There is **no** "share my focus areas" option in the MVP (recommended: do not build public disclosure at all; it adds design, moderation and consent cost for little value).

### 4.2 Edit and delete

| Action | Effect |
|---|---|
| Remove one selection | Hard delete of that row, immediately. Discover stops using it on the next load (it is read on each request, nothing is cached) |
| Withdraw consent for a sensitive area | Deletes every selection under that area in the same transaction, and records the withdrawal time on the consent row |
| "Clear all my focus areas" | Deletes all selections, consents and dismissals. Discover behaves as for a member with interests only |
| Delete account | Cascades all `needs` rows; covered by the existing account entry in the deletion register |

### 4.3 Deletion propagation (derived data included)

| Where the data could go | Rule |
|---|---|
| Discover ranking features | **Computed on read, never stored**, like M6. No materialized view, cache table, embedding or "member vector" may hold focus areas. If a cache is ever proposed, it needs its own decision, cascade delete and a test that removal takes effect on the next request |
| Recommendation explanations | Computed on read ("Because you chose Career advancement") |
| Dismissals | Deleted with "Clear all" and account deletion; expire after the retention period (section 12) |
| Founder aggregates | Only suppressed totals are stored (if at all, as weekly snapshots). Totals contain no member id, so nothing needs deleting. A total already published is not recomputed after a member leaves |
| Classification records | Belong to posts, not members. Deleted with the post (cascade) |
| AI provider | Never receives focus areas, so nothing to propagate. Posts: the provider's retention, which must be zero or short (section 9) |
| Database backups (7 days) | A restore could bring back removed selections. Proposed: the deletion register gains a kind `focus_areas` with **the member id only** and event `changed` (never which item: the register is drained to provider logs and must never carry sensitive values). After a restore, `ops.reapply_deletions` deletes all focus areas of every member with a `changed` event after the backup time, and the app asks them to choose again. Simpler alternative: accept the 7-day window and state it in the notice; recommended only if the register change proves costly |
| Provider request logs | Focus areas must be sent in the request body of RPC calls, never in a URL or query string, so they don't land in API gateway logs. Verify what Supabase logs for RPC bodies before activation |

## 5. Data minimization

1. **Store catalog ids, not words.** A selection is `(member, catalog id, priority)`.
2. **"Other / not sure" is an id**, one per domain (`relationships.other`), not a text box.
3. **No free text in the MVP.** Free text about one's own challenges is where people write the most sensitive things ("my husband drinks"). It cannot be classified without sending it to an AI (forbidden: PS rule "never send private goals"), it needs moderation and retention rules, and in a 25-member pilot the demand signal from "other" counts is enough.
   * If the founder wants suggestions anyway: a separate "Suggest something we're missing" field that is **not linked to the member**, limited to 60 characters, with a warning not to include personal details, stored without member id and deleted after the catalogue review (for example 90 days). Never used for matching.
4. No timestamps beyond `updated_at`; no order-of-selection; no time spent on each onboarding screen at member level. Onboarding completion and abandonment are measured as totals per step, without member ids.
5. Dismissal reasons are a fixed list ("Not for me", "Seen enough of this", "Not relevant to my focus"), no text.

## 6. Consent

### 6.1 Model (recommendation)

| Tier | Areas | Consent |
|---|---|---|
| Standard | Career, Personal Growth, Lifestyle, Community | The Privacy Notice plus a one-line explanation on the screen. Selecting is itself optional and active (implied consent for a clearly explained, expected use) |
| Sensitive | **Health, Finances, Purpose & Faith, Relationships** | **Express consent**, shown once per area the first time the member opens it, with an unticked box. Recorded with wording version and time in `needs.member_consents`. No selection in that area is saved without it |

Why per area and not one big consent: a member comfortable sharing career and money may not want to share faith or health; one consent for all four would push people either to share everything or nothing. Why not consent for everything: it adds friction to harmless choices like "Hobbies".

Relationships is sensitive because Marriage, Dating, Parenting and Family can reveal marital status, family status, pregnancy, or (through dating) sexual orientation.

### 6.2 Proposed wording (DRAFT, for founder and counsel)

Shown when a member first opens a sensitive area (Health shown; the others change the area name and example):

> **Before you choose anything about your health**
>
> What you pick here can say something personal about you, such as a health habit you're working on. If you choose to share it:
> * Only you can see it. Creators, other members and advertisers never can.
> * We use it only to suggest posts and creators in Discover.
> * We never use it for ads, and we never guess it from what you do.
> * You can change or remove it at any time in Settings, Focus areas. Removing it deletes it.
>
> [ ] I agree that Splitpost may use the health topics I choose to suggest content for me.
>
> [Continue] [Skip this area]

Finances example line: "such as wanting to pay off debt". Faith: "such as exploring faith or spiritual practices". Relationships: "such as your marriage, dating or family life".

Withdrawal wording: "Stop using my health focus areas. This deletes the ones you chose."

### 6.3 Existing members

ON-05 lets existing members opt in. They see the new Privacy Notice version through the existing re-acceptance screen (`20261231200000`), and focus areas stay empty until they choose to open them. Nothing is asked of a member who never opens the feature.

## 7. No inference of sensitive traits

The rule: **Splitpost never works out a sensitive focus area, a health, financial, religious or relationship condition, or any other sensitive trait of a member from what they do.** Only what a member declares is used.

### 7.1 What this forbids in Discover

| Forbidden | Allowed |
|---|---|
| Learning a sensitive-tier domain, challenge or outcome from saves, comments, reposts, views, watch time, dismissals or follows | Using what the member declared |
| Adding sensitive-tier taxonomy items to `social.discover_inferable_topics()` (the M6 allowlist must stay an allowlist and must exclude every sensitive-tier item of the new taxonomy) | Learning non-sensitive topics from behaviour, only if M6 is approved, with opt-out and reset |
| "Members like you also chose..." or any collaborative filtering that uses other members' focus areas | Popularity of a post among all members, as today's bounded repost lift |
| Suggesting a sensitive area to a member ("You might want to add Debt management") based on behaviour | A neutral, identical list of all areas shown to everyone |
| Explanations that reveal inference ("Because you seem stressed") | Explanations naming the member's own choice ("Because you chose Sleep & rest") |
| Ranking by reward balance, Connection Score, or sensitive inferred traits (DI-05) | |
| Using dismissals of sensitive-topic posts as a signal about the member | Using a dismissal only to stop showing that post or creator |

### 7.2 What this forbids in AI classification

| Forbidden | Allowed |
|---|---|
| Classifying **members** or member behaviour at all (no "this member is anxious", no engagement-pattern labels) | Classifying **posts** by subject, purpose, format and optional problem or outcome |
| Sending author id, username, display name, follower data, viewer data, comments by others, focus areas or messages | Sending the post text, caption, alt text and existing video description, with @handles replaced by a placeholder |
| Rolling sensitive-tier post labels up into a person-level attribute (for example making a creator a "mental health creator" because their posts were labelled so) | A creator **declaring** that they post about a sensitive topic (creator topics are declared today: `social.creator_topics`) |
| "Perspective" labels that infer a belief ("author is Christian") | Perspective only when explicitly stated in the post ("as a pastor", "my own experience"), stored on the post, never on the person |
| Using a classification to decide anything financial about a person (LR-07: no AI-only financial eligibility) | Using a classification as an input to Discover ranking within deterministic rules |

## 8. Safeguards for health, financial and relationship advice

Classification is not moderation, expertise checking or proof of benefit (CI-06). Separate controls:

| Safeguard | Proposal |
|---|---|
| Advice label | A post classified with a Health, Finances or Relationships advice purpose (educate or equip) shows a small line under it **only in Discover**: "Shared by a member. Not professional advice." Not on Home (Home stays unchanged and unlabelled for followed content, DI-04) |
| No expertise claims by Splitpost | No "expert", "verified", "trusted", "recommended by Splitpost" badges or words anywhere. Creator "declared expertise" (DI-02) is shown as "Posts about leadership", never "Leadership expert" |
| Creator credentials | Community Standards: don't claim a qualification you don't hold (doctor, therapist, financial adviser, pastor). Credentials are self-declared and not checked; say so |
| Self-harm and crisis | (a) A post the classifier marks with a self-harm signal is **never recommended in Discover** and goes to the existing human review queue with the safety reports (reviewed first). It still reaches followers on Home unless a moderator acts (classification is not moderation). (b) In the Health area of Focus areas, and on Discover results for emotional wellbeing topics, a permanent line: "If you're thinking about suicide or self-harm, call or text 988 (Canada and the US), any time. In an emergency, call 911." (c) The classifier never auto-removes, auto-warns or contacts anyone |
| Emotional wellbeing in the pilot | Recommended: include Sleep & rest habits, **defer "emotional wellbeing" and "stress" challenges** until the crisis line placement, review routing and moderation coverage are tested (decision P1) |
| Financial content | Discover never recommends posts classified as promoting specific investments, crypto, loans or "get rich" schemes into the Finances area; these remain subject to the existing fraud and scam rule. No paid or sponsored content is ever recommended through focus areas |
| Vulnerable-member targeting | Community Standards: don't use someone's visible struggles to sell to them, recruit them or ask for money |
| Moderation capacity | The founder is the only moderator. Sensitive areas raise the stakes of slow review. Pilot rule: safety reports reviewed within 24 hours, or registration paused |

## 9. AI processor

| Topic | Requirement |
|---|---|
| What is sent | Post text, caption, alt text, existing video description or transcript; the allowed taxonomy ids; the prompt. Nothing else. Mentions replaced with a placeholder. Images or video frames only if decision D03 approves media analysis, as a separate, later step |
| Never sent | Focus areas, consents, dismissals, member or author identifiers, usernames, follower or viewer data, points, comments by other members, feedback, privacy requests, reports. Direct messages don't exist; if they ever do, never |
| Where it runs | A server-side job reading a queue (post id and revision), not the member's browser. The job sends content only, keyed by an opaque job id |
| Provider terms required | A signed or click-through **data processing agreement**; **no training** on inputs or outputs; **zero or short retention** (target zero; at most 30 days, for abuse monitoring only); named sub-processors and notice of changes; breach notice without undue delay; deletion at end of service; processing locations stated |
| Cross-border | Assume processing in the United States. Must be in the Privacy Notice (section 6 table) and the Terms licence before the first real post is sent. For Quebec members, a privacy impact assessment of communicating outside Quebec is understood to be required first (NOT VERIFIED) |
| Posts are not public | Public previews are off; posts are visible only to signed-in members. Sending them to a provider is a disclosure to a processor, which the Terms licence ("our service providers may process it for us only to provide their services", Terms 9) arguably covers, but should say expressly |
| Member choice | Recommended for the pilot: no per-member opt-out of classification (it is a processing step for the service, like resizing images), but a clear notice. A creator can correct labels (CI-05) |
| Records | Classification row per post revision: labels, confidence, source (AI, creator, founder), model and taxonomy version, review state. Deleted with the post |
| Costs and failure | Spend cap and emergency pause (already in the source, Operational safeguards). AI failure never blocks Home distribution |
| Evidence before activation | Provider's DPA and retention settings read and recorded in `docs/LEGAL-GOVERNANCE.md` section 5 style (date, quote, URL); a test that the payload builder contains only the allowed fields |

## 10. Aggregated creator and founder intelligence

### 10.1 Thresholds

The existing threshold of 5 (view counts, Post Insights) is a **floor**, not a guarantee of anonymity (PS-04). Sensitive aggregates need more:

| Report | Minimum cell size | Extra rules |
|---|---|---|
| Founder: members with any focus area in each of the 8 dimensions | 5 (floor) | Complementary suppression; counts rounded to the nearest 5; test and founder accounts excluded |
| Founder: domain, challenge or outcome level | **10**, and only once at least **100** active non-test members exist | Same, plus no free date ranges (fixed weekly periods only), so two overlapping windows can't be subtracted to isolate one member |
| Founder: supply versus demand (members seeking a topic versus active creators serving it) | As above for the demand side | Show as bands (none, low, medium, high), not raw ratios (source asks for comparable metrics) |
| Founder: recommendation-to-follow conversion by dimension | 10 | Rates shown only when the denominator is 10 or more |
| Creator: anything about their audience's focus areas | **None in the pilot** | After the pilot, at most: "Your posts were suggested to members for Career topics N times" (content-side, non-sensitive dimensions only, threshold 10). Never sensitive dimensions, never "your audience is X% in debt" |
| Advertiser | Never any focus-area data, at any size | Catalog check |

**Complementary suppression** means: if one cell in a row is hidden, at least one more is hidden too, so the hidden value can't be worked out from the row total. Rounding totals to 5 achieves much of the same with less complexity. Recommended: both, since the code is small.

### 10.2 The pilot reality

With 25 members, all invited personally, a founder dashboard of focus areas will show almost nothing (most cells under 5), and the little it shows is guessable by someone who knows the cohort. **Recommendation: build the aggregate function with suppression, but do not expect focus-area intelligence to be useful until the cohort is in the hundreds.** Pilot learning should come from content-side measures (classification coverage, accuracy, supply by topic, Discover usage), which carry no personal sensitivity, and from asking members directly in feedback.

### 10.3 Thresholds are code, not switches

Threshold values live in the function, change only by a reviewed migration, and a catalog check asserts them. A Control Center slider would make it too easy to lower them to "see more".

## 11. Access logging

| Access path | Control |
|---|---|
| Member reading their own focus areas | Not logged (it is their data) |
| Founder aggregate function | Each call recorded in a new append-only `ops.sensitive_access_events`: who, which function, which parameters, when. No results stored |
| Founder answering an access request | Not needed: self-service export (G5) |
| Operator access through SQL Editor or a service key | Governance rule in the Privacy Notice and an internal procedure: focus-area tables are opened only for a member's own request, a legal obligation, a security incident or a restore, and each occasion is written in a dated access record. Optional technical control: enable Postgres auditing (`pgaudit`) for the `needs` schema if Supabase supports it on the project's plan (verify) |
| Backups | Supabase-managed, 7 days; restores follow `docs/RECOVERY.md` plus section 4.3 |

## 12. Retention

| Data | Retention (proposal) |
|---|---|
| Focus-area selections | While the account exists and until the member removes them. Removed immediately on removal, consent withdrawal, "clear all" or account deletion |
| Consent records | While the account exists (to show what was agreed and when). Deleted with the account, like policy acceptances. **Counsel point:** whether proof of consent should outlive the account |
| Discover dismissals | 180 days, then deleted automatically; cleared by "Clear all" and Discover reset |
| "Other" counts per domain | Totals only, no member id; kept for the pilot evaluation plus 12 months |
| Optional unlinked suggestions (if built) | 90 days or until the next catalogue review, whichever is sooner |
| Post classifications | As long as the post (cascade on delete); old revisions' labels deleted when superseded |
| AI provider copies | Provider retention, target zero, at most 30 days |
| Founder aggregate snapshots (suppressed) | Pilot evaluation plus 12 months |
| `ops.sensitive_access_events` | 24 months (aligns with breach record retention) |
| Deletion register `focus_areas` rows | Same as the register: 30 days |
| Inactive members | Proposal for later: a member inactive for 12 months is asked whether to keep their focus areas; no reply in 30 days deletes them |

## 13. Member-facing language: relevance is not quality

Discover suggests content that **matches** what a member chose. It does not judge whether the content is accurate, good, safe to follow or from a qualified person. Every member-facing string must keep these apart.

| Say | Don't say |
|---|---|
| "Matches your focus on Career advancement" | "Recommended for you", "Best for you", "Helpful for you" |
| "Because you chose Debt management" | "Experts on debt", "Trusted advice" |
| "Posts about budgeting" | "Proven ways to get out of debt" |
| "Shared by a member. Not professional advice." | "Verified", "Approved by Splitpost" |
| "Suggested because it's about leadership" | "This will help you get promoted" |
| "Your activity on posts that match your focus" (private insight) | "You're making progress", "You're growing", "You're closer to your goal" |

The source already forbids "automated claims of personal transformation" and "equating consumption with achieved life outcomes"; the table makes that operational. Creator relevance in Discover means "posts about this topic", never a ranking of who is most credible.

## 14. Where the proposal adds avoidable cost, risk or complexity

| Proposal element | Concern | Simpler alternative |
|---|---|---|
| Full four-level matrix (dimension, domain, challenge, outcome) for all eight dimensions at pilot | More sensitive data per member than Discover needs; outcomes rarely change ranking beyond the challenge | Collect dimension and domain; challenges optional; outcomes as display text tied to the challenge, not a separate selection |
| Founder intelligence by challenge in a 25-person pilot | Near-identifying; not statistically meaningful | Dimension-level only until 100 members |
| Creator-facing audience insights about needs | High privacy risk, low pilot value | None in pilot |
| Goal-aligned consumption tracking in private insights (LR-07) | Builds a behavioural record linked to sensitive declarations; risk of "you're growing" claims | Defer; if built, compute on read, member only, no stored history |
| Media analysis for photo-only and video-only posts | New processor exposure for images of people, faces, children; cost | Mark unknown in the MVP (source allows) |
| Free text "other" | Highest sensitivity per byte; moderation; AI temptation | An "other" id per domain |
| Health "emotional wellbeing" in the pilot | Crisis exposure with one moderator | Defer to after crisis safeguards are tested |
| Public disclosure of focus areas | Consent, moderation and harassment surface | Don't build |

## 15. Creator Intelligence and Supply Profiling (CR-01 to CR-12)

Added December 3, 2026, after the founder extended the scope. This section uses the same principles as sections 3 to 13 and changes one earlier recommendation (P5, see 15.8).

### 15.1 What exists today that this touches

| Existing | Fact | Source |
|---|---|---|
| One account type | Every member can post, follow and join a Clique. `social.profile_details.identity` (creator, fan or both) is **descriptive only** and grants nothing. Today it is **shown to other members** in people search and creator suggestions | `20261123000000_profile_details.sql:17-22`; `20261231000000_discovery_corrections.sql:73-76` |
| Public free text | `bio` (160 characters) and `follow_reason` (140), validated, hidden while a profile is under report (`hidden_at`), searchable by other members | `20261123000000_profile_details.sql:62-75`; discovery corrections |
| Declared creator topics | `social.creator_topics`, declared by the creator, shown and searched | `20261211000000_unified_onboarding.sql:25` |
| Verification | None of any kind exists | repository search |

### 15.2 What is private and what a creator may make public

The rule: **anything that is about the person stays private unless they choose to show it; anything that describes their content is public by default, because its only purpose is to help members find it**, and the creator sees a preview before saving.

| Field (requirement) | Default | Can the creator make it public? | Used for discovery? |
|---|---|---|---|
| Intent, "What brings you to Splitpost?" (CR-02) | **Private** | No (it is an onboarding answer, not a profile field) | Only to choose which onboarding steps to show. Never ranking |
| Existing "creator, fan or both" (`identity`) | Public today | Keep as is, or retire in favour of CR-02 [FOUNDER P23] | No |
| Sharing purposes (CR-03: educate, inspire, entertain ...) | Public | Can hide | Yes, only while public |
| Subjects (CR-04) | Public | Can hide each | Yes, only while public |
| "How my content helps people" outcomes (CR-05) | Public | Can hide each | Yes, only while public |
| Background type per subject (CR-06), except the two below | **Private** | Yes, per item | Only while public, and never as a ranking boost in high-risk subjects (15.7) |
| Background "faith and personal values" (CR-06) | **Private** | Yes, after express consent (15.3) | Only while public; never a boost |
| Background "personal experience" in a sensitive subject (health, finances, relationships, faith) | **Private** | Yes, after express consent (15.3) | Only while public; never a boost |
| Short background description, free text (CR-06) | **Private** | Yes | **No.** Display only (15.4) |
| Observed subjects, from AI labels of their posts (CR-07) | **Shown only to the creator** | Yes, opt-in | Per-post topics yes; the per-creator summary only as in 15.5 |
| Impact feedback totals (CR-07) | **Shown only to the creator**, above thresholds | Opt-in as a band ("Many members found these posts useful") after the pilot | No (popularity is not expertise) |

Why discovery uses only public declarations: if a hidden subject still made a creator appear in "Creators for Faith", the subject would be revealed anyway. Hidden must mean unused.

All fields are editable and deletable at any time (CR-08); deletion is a hard delete, cascades with the account, and the change is effective on the next request. Creator profile data lives in the `social` schema (it is public-facing by nature), **never** in the private `needs` schema, and the separation check from section 3.2 still forbids any creator-profile function from reading `needs`.

### 15.3 Faith, personal values and personal experience as background

**Yes, this is sensitive personal information about the creator.** "Faith and personal values" reveals religious or philosophical beliefs; "personal experience" with a health, money, relationship or faith subject reveals the creator's own history (for example a past illness or debt). Under PIPEDA it is understood to need express consent; under Quebec's Act, express consent for sensitive information; under the GDPR, religion and health are special category data (all understood, NOT VERIFIED).

It differs from a member's focus areas in one way: the creator usually **wants** it shown, because it is how they present themselves. So the consent covers both storing it and showing it:

> **This tells people something personal about you**
>
> Choosing "Faith and personal values" (or "Personal experience" with Health) says something about your beliefs (or your own life). It's kept private unless you choose to show it.
>
> [ ] I agree that Splitpost may keep this on my creator profile.
> [ ] Show it on my profile to signed-in members (you can hide it at any time).
>
> [Save] [Don't add this]

Recorded with wording version and time, like focus-area consent. Withdrawing deletes the item. Never inferred: an AI label on a creator's posts never produces a "faith" or "personal experience" background.

### 15.4 Free-text background description

| Rule | Proposal |
|---|---|
| Length | 200 characters, one paragraph, the same validation as `bio` (no control characters, at least one visible character) |
| Visibility | Private until the creator makes it public; when public, shown under the heading **"In their own words"** |
| Moderation | Reportable as part of the profile; hidden with the profile under report (`hidden_at`), removable by a moderator with a notice, like covers. Community Standards C3 (false qualifications) applies |
| Claims | No interface element turns words into a badge. The word "verified" or "certified by Splitpost" is refused in the field (simple check); a moderator removes other misleading claims on report. A creator may still write "I'm a registered nurse"; the label beside it says "Self-described. Splitpost doesn't check qualifications." |
| Not processed | Never sent to the AI classifier, never used for ranking or search matching beyond what the creator makes public, never used in founder aggregates (only "has a description: yes or no" counts) |
| Retention | Until edited or deleted, or the account is deleted |

### 15.5 The observed creator profile (AI labels aggregated per creator)

**Is it profiling?** Classifying one post is about content. **Summarising a named creator's posts into "this creator mostly posts about X" is an evaluation of a person's characteristics**, which is understood to be profiling under the Quebec Act (technology that allows a person to be profiled must be disclosed, with a way to activate it, and be off by default) and is new personal information about the creator under PIPEDA, needing an identified purpose and reasonable expectations (NOT VERIFIED). Members posting publicly to signed-in members don't necessarily expect a machine-made summary of themselves.

Safe design (recommendation):

1. **Not stored.** The per-creator summary is computed on read from the topics of the creator's live, public posts (like Discover affinity). No "observed profile" table.
2. **Never sensitive.** Sensitive-tier topics (health, finances, faith, relationships) are never summarised per creator unless the creator has publicly declared that subject. This keeps rule 7.2 (no rolling sensitive post labels up into a person) intact.
3. **The creator sees it first.** In Your Insights: "Based on your recent posts, Splitpost thinks they're mostly about Career and Music. Not right? Correct a post's topics or hide this." Labelled "Suggested by AI from your posts".
4. **Public display is opt-in.** Shown on the profile only if the creator turns it on, labelled "Based on recent posts (suggested by AI)".
5. **Opt-out of summarising.** A creator can turn the summary off. Their posts are still matched individually in Discover (that is content matching, not a profile of them), but no per-creator summary is used for creator discovery or founder comparisons.
6. **Default for creator discovery ranking:** per-post topic matches only, which works without any summary. The summary adds little ranking value in the pilot.

Whether the summary must be **opt-in** (off by default) for Quebec creators, rather than opt-out, is a counsel question; under the "stricter rule for everyone" assumption of section 2, the safest choice is opt-in for any use beyond showing it privately to the creator [FOUNDER P18].

### 15.6 Impact intelligence (audience feedback) without revealing consumers

A consumer saying "this helped me" on a post about debt reveals something about them. Rules:

1. **Neutral feedback options**: "Useful" and "Not for me" only. No "This helped my anxiety", no free text, no link to the member's focus areas.
2. **Anonymous to the creator**, always. Only totals, never who, never when to the hour.
3. **Thresholds:** a post's feedback total is shown to its creator only at **10 or more distinct members**; for posts with a sensitive-tier label, only combined across the creator's posts over 28 days, at 10 or more. Below that: "Not enough feedback yet".
4. **No points** for giving feedback and no effect on the creator's points (farming and reciprocity rings).
5. **Not popularity, not expertise.** Impact totals are never shown as "expert", "top" or "trusted", never used to rank creators in high-risk subjects, and only after the pilot may a creator choose to show a coarse band publicly.
6. Feedback rows (member, post, choice, date) are kept 180 days, deleted with either account or the post, and never exported to the creator or founder at member level.

### 15.7 Self-described versus verified, and high-risk content without verification

**Labelling rule:** Splitpost verifies nothing (CR-12), so **nothing is ever labelled "verified", "expert", "certified", "trusted" or "top"**. Each kind of information carries its source:

| Kind | Label shown |
|---|---|
| Declared (CR-03 to CR-06) | "Self-described" |
| Observed (CR-07) | "Based on recent posts (suggested by AI)" |
| Impact (CR-07) | "Members' feedback" with a band, never a rank |
| Any qualification wording | "Self-described. Splitpost doesn't check qualifications." |

**High-risk subjects** (health, finances including investing, debt and loans, relationships counselling, legal matters, and anything touching self-harm). Without verification, these safeguards apply:

1. **Self-declared qualifications never boost ranking** in high-risk subjects. Otherwise a false "I'm a doctor" buys reach, which is exactly the harm verification would prevent.
2. Creators are recommended in high-risk subjects (creator discovery, CR-09) only if their account is at least [parameter: minimum account age] old, they have published at least [parameter: minimum posts] posts, and they have no upheld moderation action in the last 90 days.
3. Creator cards in high-risk subjects show the advice line "Shares personal views and experience. Not professional advice."
4. Emotional wellbeing and self-harm subjects: no creator recommendations in the pilot (consistent with P1).
5. A reported false qualification is handled under Community Standards C3: the moderator removes the background item or description, with a notice and appeal.
6. Content opportunities (15.8) never encourage creators to post in high-risk subjects in the pilot.

### 15.8 Founder supply and demand (CR-10) and content opportunities (CR-11): resolving the conflict with P5

**CR-10, founder.** Same thresholds as P4 for demand (5 for dimensions, 10 for finer levels, finer only from 100 active members, complementary suppression, rounding). Supply side counts creators by declared and observed subject, at 5 or more creators per cell. **Declared versus observed differences are reported only in aggregate** ("12 creators declare Finances; 7 of them have recent posts labelled Finances"), never as a per-creator list: a per-creator "claims X but posts Y" list would be a judgement of individuals made by AI. Individual misrepresentation is handled only through reports and moderation.

**CR-11, the conflict.** P5 said no creator-facing focus-area insights. A card that tells a creator "your audience needs help with debt" would reveal members' private focus areas to a creator, in a small audience almost individually. That stays ruled out.

**Recommended design (resolves the conflict):**

| Rule | Value |
|---|---|
| Source of demand | **Platform-wide** demand, never the creator's own followers, Clique or viewers |
| Dimensions | Non-sensitive only: Career, Personal Growth, Lifestyle, Community. Never Health, Finances, Purpose & Faith or Relationships in the MVP |
| Matching | Shown to a creator only for subjects they have **publicly** declared or posted about |
| Minimum size | At least **100 active non-test members** platform-wide before the card exists, and at least **10** members behind any topic named |
| Wording | Coarse, no numbers: "Members are looking for more posts about interview skills. You post about Career." |
| Refresh | Weekly, fixed snapshot, so differences between days can't isolate a member who just joined |
| Advisory only | No points, no ranking boost for following it, dismissable, "Post what you want" stays the message |
| In the pilot (25 members) | The data card cannot meet the minimum, so **the card shows founder-written opportunities** (editorial, no member data) or is hidden |

**Recommendation:** amend P5 to "no creator-facing insight about **their own audience's** focus areas; platform-wide, non-sensitive, thresholded opportunities allowed from 100 active members; editorial card in the pilot". Sensitive-dimension opportunities wait until after the pilot and a fresh decision.

### 15.9 Where this extension adds avoidable complexity

| Element | Concern | Simpler alternative |
|---|---|---|
| Seven background types per subject | Heavy onboarding, sensitive items, invites credential claims | Make background entirely optional and later than first setup; start with three types: professional or study, personal experience, interest or hobby. Faith and values as a fourth only if P15 says so |
| Observed creator profile as a stored, public object | Profiling, accuracy disputes | Per-post matching plus a private, computed-on-read summary |
| Impact feedback per post | Reveals consumers in small audiences; farming | Totals over 28 days at 10 or more |
| Data-driven opportunities card in a 25-member pilot | Can't meet any safe threshold | Editorial card |
| Per-creator declared versus observed list | AI judgement of individuals | Aggregate only |

## (a) Data inventory: new personal data

| Data | Sensitivity | Purpose | Legal basis and consent | Retention | Who can access |
|---|---|---|---|---|---|
| Focus areas in standard dimensions (Career, Personal Growth, Lifestyle, Community) | Moderate | Discover suggestions and explanations | Consent (optional, active choice, notice) | Until removed or account deleted | Member; operator only under section 11; founder in suppressed totals |
| Focus areas in sensitive dimensions (Health, Finances, Purpose & Faith, Relationships) | **High** (health, financial, religious, family or sexual life) | Discover suggestions and explanations | **Express consent** per dimension, withdrawable | Until removed, consent withdrawn, or account deleted | As above; founder totals at stricter thresholds |
| Priority flags | Same as the selection | Order suggestions | Same as the selection | Same | Same |
| Consent records | Moderate (reveals that a sensitive area was opened) | Proof and enforcement of consent | Necessary to honour consent | While the account exists | Member; operator |
| "Other / not sure" selections | Same tier as the domain | Catalogue demand | Same as the selection | Same | Member; totals for founder |
| Discover dismissals | Low to moderate (a dismissal of a sensitive post) | Stop showing dismissed items | Part of the service, notice | 180 days | Member; operator |
| Recommendation explanations | Same as the selection | Transparency | Computed on read, not stored | Not stored | Member only |
| Onboarding step totals | Low (no member id) | Completion and abandonment (pilot measure) | Notice (measurement in totals) | Pilot plus 12 months | Founder |
| Post classifications (subject, purpose, format, problem or outcome, perspective, provenance) | About content; can be sensitive when a post discloses the author's own situation | Discover, supply measurement | Terms licence and notice (processing of posted content); creator can correct | Lifetime of the post revision | Author (their own labels, for correction), founder (content totals), the system |
| Content sent to the AI provider | As the post | Classification | Notice and Terms (processor, cross-border) | Provider retention, target zero | Provider under DPA |
| Creator corrections of labels | Low | Accuracy | Part of the service | With the post | Author, founder |
| Sensitive access log | Low (operator identity, function) | Accountability | Legitimate operational need | 24 months | Founder |
| Optional unlinked suggestions (only if built) | Unknown (free text) | Catalogue expansion | Notice; not linked to a member | 90 days | Founder |
| Loyalty tier per creator and member (owned by the loyalty document) | Low to moderate (shows a relationship) | Simulated CP | Rewards Rules | As the ledger | Member; the creator only as totals; founder |
| Intent answer, "What brings you to Splitpost?" (CR-02) | Low | Choose onboarding steps; totals | Notice; optional | While the account exists | **Private:** member; founder in totals |
| Sharing purposes, subjects, outcomes (CR-03 to CR-05) | Low (moderate for subjects in sensitive areas) | Creator discovery (CR-09); supply totals | Notice; creator's choice to publish | Until edited or account deleted | **Public by default, creator can hide each**; hidden items unused |
| Background type per subject (CR-06), general | Moderate | Display; supply totals | Notice; creator's choice | Until edited or account deleted | **Private by default; creator may make each public** |
| Background "faith and personal values" or "personal experience" in a sensitive subject | **High** (religious belief, own health or financial history) | Display only | **Express consent** to keep, separate choice to show | Until withdrawn or account deleted | **Private by default; public only by explicit choice** |
| Background consent records | Moderate | Proof of consent | Necessary | While the account exists | Creator; operator |
| Background free-text description (CR-06) | Moderate (may contain claims or personal detail) | Display only | Notice; creator's choice | Until edited or account deleted | **Private by default; creator may make public**; moderators on report |
| Observed subject summary per creator (CR-07) | Moderate (an AI-made evaluation of a person) | Shown to the creator; creator discovery and founder supply totals only as P18 decides | Notice; opt-out at least, opt-in for public display [COUNSEL: opt-in for Quebec] | **Not stored** (computed on read) | **Creator only; public only by opt-in**; founder in totals |
| Impact feedback ("Useful", "Not for me") per member and post (CR-07) | Moderate (can hint at the giver's needs) | Creator impact totals | Notice; optional act | 180 days; with either account or the post | Giving member; creator **totals only at 10+**; founder totals |
| Creator moderation history used for high-risk eligibility | Moderate | Safety (15.7) | Existing moderation basis | Existing enforcement retention | System; moderator |

## (b) Governance document changes

Proposed redlines, each marked DRAFT and never published, in [policy-drafts/](policy-drafts/README.md):

| Document | File | Main changes |
|---|---|---|
| Member Privacy Notice | [PRIVACY-NOTICE-FOCUS-AREAS-REDLINE-DRAFT.md](policy-drafts/PRIVACY-NOTICE-FOCUS-AREAS-REDLINE-DRAFT.md) | Focus areas, sensitive areas and consent, no inference, never ads or creators, AI classification and provider, cross-border, aggregate thresholds, retention, access control, sensitive interests no longer shown (G1) |
| Terms of Service | [TERMS-REDLINE-DRAFT.md](policy-drafts/TERMS-REDLINE-DRAFT.md) | Licence covers AI classification by a processor; not professional advice; no outcome guarantee; points and future marketplace |
| Community Standards | [COMMUNITY-STANDARDS-REDLINE-DRAFT.md](policy-drafts/COMMUNITY-STANDARDS-REDLINE-DRAFT.md) | Advice content, false credentials, exploiting struggles, asking for others' focus areas, crisis line placement |
| Rewards Rules | [REWARDS-RULES-REDLINE-DRAFT.md](policy-drafts/REWARDS-RULES-REDLINE-DRAFT.md) | Governance clauses only: focus areas never affect points; future marketplace not promised; no transfer of tiers; leaving always allowed |
| Constitution (v0.1 draft) | [CONSTITUTION-REDLINE-DRAFT.md](policy-drafts/CONSTITUTION-REDLINE-DRAFT.md) | A principle on private, chosen growth; commitments not to infer, sell or expose focus areas |
| Creator guidance (new) | [CREATOR-GUIDANCE-DRAFT.md](policy-drafts/CREATOR-GUIDANCE-DRAFT.md) | How classification works, correcting labels, advice content, credentials, no tags required; creator profile fields, self-described labels, observed summary, feedback and opportunities |

Creator profile data (section 15) adds clauses to the Privacy Notice (P18 to P25 in that draft), Terms (T8, T9), Community Standards (C9, C10) and the Constitution (K9).

**Versioning recommendation:** do not issue these as a separate round. Fold the Privacy Notice changes into the pending 1.1 draft (or issue 1.2 replacing it before 1.1 is ever required), and the Rewards Rules changes into the pending 1.2 draft. Terms and Community Standards go from 1.0 to 1.1. Members then re-accept once through the existing mechanism (`20261231200000`).

## (c) Risk register

Likelihood and impact: Low, Medium, High. Owner: **Founder** (accountable for privacy and the person in charge of personal information); **Engineering** (the build sessions, under founder direction); **Moderator** (today the founder); **Counsel** (only if the founder engages one).

| # | Category | Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|---|
| R1 | Privacy | Focus areas exposed to another member or creator by a function mistake | Medium | High | Separate schema, no grants, own-row functions, catalog check allowlist, tests for every reader | Engineering |
| R2 | Privacy | Re-identification from founder aggregates in a small, personally invited cohort | High | High | Dimension-level only in pilot, thresholds 5 and 10, complementary suppression, rounding, fixed periods | Founder |
| R3 | Privacy | Operator reads focus areas through SQL Editor without need | Low | High | Access procedure and record, optional pgaudit, IDs only | Founder |
| R4 | Privacy | Removed focus areas return after a backup restore | Low | Medium | Deletion register `focus_areas` event (member id only) and re-apply | Engineering |
| R5 | Privacy | Sensitive values leak into logs (URL parameters, error messages, register drain) | Medium | Medium | Request bodies only, no values in errors, register carries member id only | Engineering |
| R6 | Privacy | Sensitive interests already public and searchable (G1) | High (exists today) | Medium | Hide sensitive interests from others; refuse as search filter | Engineering, Founder |
| R7 | Privacy | Behavioural inference of sensitive traits creeps in through a later ranking change | Medium | High | Inferable-topic allowlist; catalog check that Discover never reads `needs` with behaviour tables to derive sensitive items; review rule in Constitution | Engineering |
| R8 | Privacy | AI provider retains or trains on posts | Medium | Medium | DPA, no-training and retention settings verified and recorded; payload test | Founder |
| R9 | Regulatory | Consent judged not meaningful or not express for sensitive data (PIPEDA, Law 25) | Medium | High | Per-dimension express consent, recorded, withdrawable; notice wording; counsel question | Founder, Counsel |
| R10 | Regulatory | Quebec member admitted without French text, PIA for transfers, or profiling off by default | Medium | Medium | Jurisdiction check per invitee (existing practice); defaults off; PIA template before inviting Quebec residents | Founder |
| R11 | Regulatory | EU or UK member: special category data without GDPR basis | Low | High | Jurisdiction check per invitee; do not invite until addressed | Founder |
| R12 | Safety | Self-harm or crisis content recommended to a member who chose a wellbeing area | Medium | High | Never recommend self-harm-signal posts; review queue; 988 line; defer emotional wellbeing challenges | Moderator, Engineering |
| R13 | Safety | Harmful health or financial advice gains reach through goal-aware Discover | Medium | High | Advice labels, no expertise claims, scam and investment exclusions in Finances, existing misinformation rule, reports | Moderator |
| R14 | Safety | Members exploit visible struggles (for example in comments on a "debt" post) to sell or recruit | Medium | Medium | New Community Standards rule; reports; focus areas never visible | Moderator |
| R15 | Safety | A minor joins (self-declared age) and receives dating or relationship content | Low | High | Existing adult declaration; closing accounts found under age; no change to adult-only controls | Founder |
| R16 | Manipulation | Consistency multipliers, tier loss and replacement cooldown create pressure to stay or engage (loss aversion, streak anxiety) | High | Medium | No countdowns or "you'll lose" copy; leaving always allowed and instant; no notifications about tiers at risk; grace periods; plain explanation | Founder, Engineering |
| R17 | Manipulation | Points combined with goal-aware recommendations steer vulnerable members toward engagement over wellbeing | Medium | Medium | No CP for goal alignment (D05 default); private insights without progress claims; content relevance language | Founder |
| R18 | Manipulation | Onboarding nudges members into sensitive disclosure | Medium | Medium | Equal-weight skip, no preselection, consent screen, completion with no focus areas | Engineering |
| R19 | Reputational | "Splitpost knows I'm in debt" perception, or a leak of sensitive focus areas | Medium | High | Minimal data, strong separation, clear notice, early member feedback | Founder |
| R20 | Reputational | Faith framing (the Matthew 4:19 inspiration) read as religious steering of Discover | Low | Medium | Neutral catalogue across traditions and none; faith only declared, never inferred or promoted by default; keep inspiration out of ranking rules | Founder |
| R21 | Reputational, regulatory | Overclaiming outcomes ("who you follow influences who you become") in marketing or app copy | Medium | Medium | Section 13 language rules; Competition Act care; no transformation claims | Founder |
| R22 | Financial liability | Members treat simulated CP as owed value, especially with a "future marketplace" in view | Medium | High | Label simulated everywhere; no value or timing promises; no conversion of history without consent; Rewards Rules wording | Founder |
| R23 | Financial liability | A future marketplace creates an outstanding points liability, expiry rules, gift card rules and possibly money services or contest rules | Low now, High later | High | Targeted legal review (already a trigger in `LEGAL-GOVERNANCE.md` section 3) and reserve modelling before any real redemption; no double funding from the fan pool | Founder, Counsel |
| R24 | Financial liability | Creator relies on loyalty tiers or the 40:20:40 baseline as a promise of income | Medium | Medium | Constitution and Rules wording: simulated, prospective changes, no entitlement | Founder |
| R25 | AI errors | Misclassification labels a post as advice or a sensitive topic (for example a birthday post as marriage advice) | High | Low to Medium | Confidence threshold, low confidence stays unclassified, creator correction, sampled review, never public labels except the advice line | Engineering |
| R26 | AI errors | Classifier misses a self-harm signal, or flags benign content | Medium | Medium | Classifier is an extra signal only; reports and human review remain primary; never automatic action | Moderator |
| R27 | AI errors | Prompt injection in post text manipulates labels (for example to gain Discover reach in a popular area) | Medium | Low | Output validated against allowed ids; caps per creator per topic; spot checks; labels never grant rewards | Engineering |
| R28 | Cost | AI spend overruns | Medium | Low | Spend cap, pause, reclassify only on material revision | Engineering, Founder |
| R29 | Governance | Policies drift from code (a promise the code does not keep) | Medium | High | Existing rule: never publish a draft that promises what code does not do; catalog checks that encode each promise | Engineering |
| R30 | Privacy | Creator's faith or personal health background shown without meaningful consent | Medium | High | Private by default; express consent; separate show choice; withdraw deletes | Engineering |
| R31 | Regulatory | Observed creator summary is profiling without required transparency or default (Quebec) | Medium | Medium | Not stored; creator sees it first; public opt-in; opt-out; counsel question | Founder, Counsel |
| R32 | Privacy | Impact feedback or opportunities card reveals individual consumers' needs | Medium | High | Platform-wide only, non-sensitive, 100 members and 10 per topic, coarse wording, weekly snapshots; feedback totals at 10+ | Engineering |
| R33 | Safety | False self-declared qualifications gain reach in health or finance | High | High | No ranking boost from declared qualifications; "Self-described" labels; eligibility rules; moderation on report | Moderator, Engineering |
| R34 | Reputational | Members read "suggested creator" as "endorsed expert" | High | Medium | Label rules (15.7); no "expert", "top" or "verified" anywhere; advice line on cards | Founder |
| R35 | AI errors | Observed summary misdescribes a creator, or AI judgement used against them (declared versus observed) | Medium | Medium | Creator sees and corrects; aggregate-only founder comparisons; no automatic action | Engineering |
| R36 | Manipulation | Opportunities card or impact totals push creators toward high-risk advice to gain reach | Medium | Medium | No high-risk opportunities in pilot; advisory only; no points | Founder |

## (d) Founder decisions

| # | Decision | Options | Recommendation | Can work proceed first? |
|---|---|---|---|---|
| P1 | Which sensitive dimensions are in the **pilot** catalogue | (a) All four, with express consent; (b) all four, but Health limited to Fitness & nutrition and Sleep & rest, with emotional wellbeing and stress deferred; (c) exclude Health and Faith; (d) no sensitive dimensions in the pilot | **(b).** Faith, Finances and Relationships with express consent; Health without emotional wellbeing until crisis safeguards are tested. Excluding Faith would cut against the product's purpose, and declared faith is no riskier than the faith interest members can already declare | **Yes.** Catalogue has a sensitivity tier; only seed rows wait |
| P2 | Consent model | (a) Notice only; (b) express consent per sensitive dimension; (c) express consent for every selection | **(b)** | Yes, build (b) |
| P3 | AI provider data terms | (a) Provider with DPA, no training, zero retention; (b) standard API terms with up to 30 days' retention for abuse monitoring, no training; (c) self-hosted or Canadian-hosted model | **(a) or (b)** with no training as a hard requirement; (c) only if Canadian residency becomes a requirement (higher cost and effort) | Yes, with a stub adapter. **No real post is sent until decided** |
| P4 | Thresholds | (a) 5 everywhere; (b) 5 for dimensions, 10 for anything finer, finer levels only from 100 members, complementary suppression and rounding; (c) higher | **(b)**, fixed in code | Yes |
| P5 | Creator-facing focus-area insights | (a) None in the pilot; (b) content-side counts for non-sensitive dimensions at 10 | **(a)** | Yes |
| P6 | Free text "other" | (a) None, "other" as an id; (b) unlinked suggestion box; (c) linked free text | **(a)**, (b) only if the catalogue review needs it | Yes |
| P7 | Existing public sensitive interests (G1) and family in ad sensitivity (G2) | (a) Fix now as an independent change; (b) fix with this scope; (c) leave | **(a)** | Yes, independent |
| P8 | Naming | "Focus areas" or keep "goals" | **"Focus areas"** | Yes |
| P9 | Discover behavioural personalisation default (M6) | (a) On by default; (b) off for Quebec members; (c) off for everyone | **(c)**: simplest, and the stricter rule anyway | Yes |
| P10 | Policy release path | (a) Separate versions for this scope; (b) fold into Privacy Notice 1.1 and Rules 1.2 drafts, one re-acceptance | **(b)** | Yes, drafting |
| P11 | Advice labels and crisis line wording | Approve the wording in section 8 or amend | Approve as drafted, review with counsel if engaged | Yes |
| P12 | Retention values | Approve section 12 or amend | Approve; consent record after account deletion is a counsel question | Yes |
| P13 | Reassessment under `LEGAL-GOVERNANCE.md` section 3 | (a) Founder reassessment only; (b) targeted review on sensitive-data consent, AI transfer and Quebec | **(a) before the pilot, plus (b) limited to three questions** (express consent wording, AI processor transfer, Quebec PIA) if the founder will invite Quebec or EU residents | Yes; blocks Production activation only |
| P14 | Goal-aligned consumption insights (LR-07) | (a) Build in MVP; (b) defer | **(b)** defer | Yes |
| P5 (revised) | Creator-facing demand insights (CR-11) | (a) None; (b) platform-wide, non-sensitive, from 100 members and 10 per topic, coarse wording, editorial card in the pilot; (c) audience-specific | **(b)**; never (c) | Yes |
| P15 | Faith and personal values, and personal experience in sensitive subjects, as creator background | (a) Include with express consent and separate show choice; (b) exclude from the pilot; (c) include without consent | **(a)** | Yes; the consent screen is the same pattern as P2 |
| P16 | Default visibility of creator fields | (a) Content fields public, person fields private (15.2); (b) all private until published; (c) all public | **(a)** | Yes |
| P17 | Background free text | (a) 200 characters, private by default, moderated like bio, not used for AI or ranking; (b) none in MVP | **(a)**, or (b) if moderation capacity is a concern | Yes |
| P18 | Observed creator summary | (a) Computed on read, creator-only, public opt-in, opt-out of use; (b) the same but opt-in for any use; (c) stored public profile | **(b)** under the stricter-rule assumption; (a) only if counsel advises it is enough | Yes |
| P19 | Impact feedback | (a) "Useful" and "Not for me", totals at 10+, no points; (b) defer | **(a)** | Yes |
| P20 | Declared versus observed reporting (CR-10) | (a) Aggregate only; (b) per-creator list | **(a)** | Yes |
| P21 | Self-declared qualifications in high-risk subjects | (a) Display only, never a ranking boost, eligibility rules (15.7); (b) boost them | **(a)**, with the parameter values set by you | Yes; parameters before staging |
| P22 | Number of background types | (a) The seven in CR-06; (b) three or four to start | **(b)** for a short onboarding; (a) is not unsafe, only heavier | Yes |
| P23 | Intent answer (CR-02) and the existing public "creator, fan or both" | (a) Intent private; retire the public field; (b) keep both; (c) intent public | **(a)** (CR-01: one account type) | Yes |

### Decisions grouped by when they are needed

| When | Decisions |
|---|---|
| **Immediately** (shapes what is built) | P2 consent model; P7 existing gaps G1 and G2; P8 naming; P10 policy release path; P15 sensitive background; P16 default visibility; P23 intent answer; P5 revised (opportunities design) |
| **During implementation** | P4 thresholds; P6 free text "other"; P9 personalisation default; P12 retention; P14 goal insights; P17 background free text; P18 observed summary; P19 impact feedback; P20 declared versus observed; P22 background types |
| **Before staging activation** | P1 sensitive dimensions (seed rows); P3 AI provider terms (before any post, even test posts, is sent to a provider); P11 advice and crisis wording; P21 high-risk eligibility parameter values |
| **Before the external pilot** | P13 reassessment and any targeted review; policy versions approved, published and required; Quebec privacy impact assessment if Quebec residents are invited; counsel questions in the policy drafts |
| **Before commercial activation** (real advertising, real redemption or marketplace, paid creator products) | Confirm focus areas and creator background never feed ads; targeted legal review for redemption (points liability, expiry, gift cards); any creator-facing insight beyond P5 (b), including sensitive dimensions or public impact bands; any verification or credential programme |

## (e) What must be true before Production activation

Nothing here is activated in Production by this scope alone (source, section 3). Before the switch for focus areas or classification is turned on in member Production:

**Founder decisions and policies**
1. P1 to P4 and P10 decided and recorded in the decision register.
2. Privacy Notice, Terms, Community Standards and Rewards Rules versions containing these changes approved by the founder, with no placeholder left, published through the existing mechanism, and **required** (`ops.set_policy_requirements`), so every member has accepted them before using focus areas.
3. A dated reassessment entry in `docs/LEGAL-GOVERNANCE.md` section 7 covering sensitive information, the AI processor and new transfers; targeted review done if P13 (b).
4. A privacy impact assessment record (short, in the repository) for focus areas and AI classification; required before inviting Quebec residents (understood, NOT VERIFIED).

**Data protection**
5. `needs` schema with no grants, own-row functions only, catalog check allowlist passing; tests prove another member, a creator, the ads schema, and every founder function except the aggregate one cannot read selections.
6. Express consent enforced server-side: a sensitive selection without a current consent row is refused.
7. Removal, consent withdrawal, "clear all" and account deletion proven to delete in the same transaction; Discover reflects it on the next request; deletion register re-apply tested on staging.
8. No focus-area value appears in any URL, error message, log line or register row (test).
9. Self-service view and export of focus areas.
10. Founder aggregate function with thresholds, complementary suppression and rounding, tested with small cohorts (1 to 9 members in a cell); access events recorded.
11. G1 and G2 fixed.
12. Ads: catalog check that no `ads` function references `needs`; contextual ads use an allowlist of non-sensitive topics; no content-associated ad on posts with a sensitive-tier label.

**AI**
13. Provider selected (P3); DPA, no-training and retention settings read and recorded with date and source; processing location in the Privacy Notice.
14. Payload test: only allowed fields leave; no identifiers.
15. Spend cap and emergency pause working; AI failure leaves Home unaffected (test).
16. Representative accuracy evaluation done, including false labels on sensitive topics and the self-harm signal.

**Safety**
17. Advice label, crisis line and self-harm routing live and tested; self-harm-signal posts excluded from Discover.
18. Moderator coverage plan: safety reports within 24 hours or registration paused.

**Creator intelligence (section 15)**
21. Hidden creator fields proven unused by discovery, search and the opportunities card; sensitive background stored only with a consent row.
22. Observed summary not stored, never includes sensitive-tier topics unless publicly declared, and follows P18.
23. Impact totals and opportunities suppressed below their thresholds (tests with 1 to 9 members); no member id reaches a creator.
24. No "verified", "expert", "certified", "trusted" or "top" wording anywhere in the app (string test); self-declared qualifications give no ranking boost.

**Unchanged controls confirmed**
25. Adults only declaration, 25-member cap, invitation and referral only, rewards paused, unified economy off, advertising off, previews off: all still in force (Production checks pass).
26. Founder accepts the complete journeys on staging with screenshots, including a member who skips every focus area and a member who removes a sensitive area.
