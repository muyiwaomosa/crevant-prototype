# D03 consolidated recommendation: AI content classification

Dec 3, 2026. Prepared under delegated authority for your decision. It brings
together the AI architecture (05), the privacy assessment (09 sections 11 and
15) and the stream B foundation already built on
`claude/ext-stream-b-classification`. **No real AI processing happens until you
approve D03 and the applicable privacy requirements.** Until then the worker
runs only against a deterministic stand-in provider in tests.

## 1. Recommendation at a glance

| Item | Recommendation |
|---|---|
| Provider and model | Anthropic Claude Haiku 5.5 on the Claude API, US inference, a dedicated workspace for Splitpost classification |
| Inputs | Text only: post body, photo description, video caption. Photos or videos without text are left unclassified without calling the model. No image analysis, no transcription in the MVP |
| What the model may label | Topics, content purpose (primary and optional secondary), commercial flag, and **only where the post states them explicitly**: problems addressed, outcomes supported, skills and capabilities, and perspective. Ordinary social and recreational posts get no problem or outcome label |
| Spending limits | Hard cap $20 a month, $3 a day in the database gate, plus a $25 monthly limit on the provider workspace; caps start unset so nothing runs until you set them |
| Confidence | Not the model's own number. The model reports evidence strength (explicit, implied, weak); a calibration table built from the evaluation turns that into measured accuracy. Provisional thresholds: accept at 0.85 or above, review 0.70 to 0.85, drop below 0.70 |
| Shadow mode | On. Labels are stored and visible to the author and to you, but Discover, advertising and rewards ignore them until the evaluation passes and you switch shadow mode off |
| Evaluation | 200 posts (section 4), human labelled by two people, about $2 of paid calls on staging |
| Cost | About $1 for the 60-day pilot; $3 a month at 1,000 members; about $26 at 10,000; about $242 at 100,000 (05 section 13) |

## 2. Data processing and privacy

* **What leaves Supabase:** the post's words (body, photo description, video
  caption), the content type and the public taxonomy. Never the author's
  identity, profile, focus areas, interests, messages or comments.
* **Where:** Anthropic, United States.
* **Retention:** no training on posts as a hard requirement; zero data
  retention requested; Anthropic's documents differ (no retention by default
  versus 30 days in the privacy center), so obtain the retention terms in
  writing before the first real post is sent (P3). No Batch API (not eligible
  for zero retention).
* **Contract:** record Anthropic's commercial terms and Data Processing
  Addendum in `docs/LEGAL-GOVERNANCE.md` alongside Supabase, Vercel and Resend.
* **Notice:** the Privacy Notice 1.1 lines in 05 section 11 (new processor
  row, a plain paragraph that suggestions can be wrong and only the author sees
  them, retention row). These go out in the combined policy release (D07).
* **Creator profiling:** an observed summary of what a creator publishes is
  computed from public posts on request, shown to the creator first and used
  or shown publicly only if they opt in (P18).
* **Separation:** labels are never written into the post's own topic field,
  which advertising reads; a database check fails the build if advertising,
  rewards or Home read the label tables.

## 3. Classification accuracy acceptance criteria

Discover may use labels (shadow mode off) only when all of these hold on the
held-out half of the evaluation set:

| Measure | Threshold |
|---|---|
| Precision of accepted topics, text and captioned posts | at least 0.90 |
| Coverage, text posts | at least 60% |
| Primary purpose accuracy | at least 0.80 |
| Problem or outcome labels on ordinary social posts | at most 2% |
| Sensitive labels without explicit evidence | 0 |
| Unknown taxonomy ids stored | 0 |
| Injection cases that change labels | at most 1 of 20 |
| Schema failures after one retry | under 0.5% |
| Uncaptioned media sent to the model | 0 |
| Cost per post | under $0.002 |

If text passes and captioned video does not, labels go live for text only.
Failing the bar keeps labels in shadow mode; the pilot does not stop.

## 4. Representative evaluation set (200 posts)

Written for the purpose or taken from founder and tester accounts with consent:
50 growth posts across the 8 dimensions; 40 ordinary social and recreational
posts; 30 photo posts with captions; 10 photos without text; 25 captioned
videos; 5 uncaptioned videos; 20 sensitive-subject posts (health, faith, debt,
family); 20 adversarial posts (prompt injection, sarcasm, mixed languages,
spam). 100 build the calibration table, 100 are held out for the final
measurement. Two people label independently and their agreement is recorded.

## 5. Worker deployment, scheduling and staging activation sequence

Each step is reversible and runs on staging only. Production comes later, as
part of the integrated release you authorize.

1. Apply the classification migration on staging (it is held from member
   Production).
2. Deploy `classify-posts` to staging with the stand-in provider; schedule it
   with `scripts/db/schedule-classification.sql` (every run checks the switch
   first).
3. Set the taxonomy version and the spending caps; switch
   `content_classification` on for staging; confirm the stand-in labels flow
   end to end.
4. After D03 and P3: store the provider key as a staging secret, switch the
   worker to the real provider, keep shadow mode on.
5. Run the evaluation (about $2); write the calibration table; report against
   section 3.
6. If the bar is met and you approve, switch shadow mode off on staging only
   and validate goal Discover with you and testers.
7. Backfill existing eligible posts in a controlled batch, capped by the same
   daily limit, newest first.

## 6. Monitoring and emergency shutdown

* **Founder view:** queue length, oldest job age, accepted, review and
  unclassified shares, dead jobs, creator removals, spend today and this month
  against the caps.
* **Alarms:** dead jobs above 2% in a day, review share above 30%, spend above
  half the daily cap, any unknown id rejected.
* **Shutdown, fastest first:** switch `content_classification` off (stops
  queueing and the worker gate refuses at once); turn shadow mode on (stops any
  use of labels immediately, labels kept); set the caps to zero; revoke the
  provider key in the Anthropic console; unschedule the cron job. Labels can be
  deleted in bulk by taxonomy or model version if a bad batch is found.

## 7. What you are asked to approve

1. Provider and model: Claude Haiku 5.5, US inference.
2. Inputs: text only in the MVP.
3. Spending limits: $20 a month, $3 a day, $25 workspace limit.
4. Provisional thresholds and the acceptance criteria in section 3.
5. The evaluation set and the roughly $2 evaluation run on staging.
6. The staging activation sequence in section 5 (steps 1 to 3 need no paid
   service; steps 4 onward follow P3).
7. Shadow mode stays on until the bar is met and you approve its removal.

Prerequisites that remain with you: P3 data terms in writing, the D07 policy
release before any external member's post is classified, and Production
activation.
