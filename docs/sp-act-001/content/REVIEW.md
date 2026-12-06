# SP-ACT-001: sample content review

How sample creator content is reviewed, approved and loaded, and a self-review of the batches drafted so far. Personas: [PERSONAS.md](PERSONAS.md). Plans: [plans/](plans/). Schedules: [schedules.json](schedules.json). Design of the queue and loader: [SIMULATION-45-DAY.md](../SIMULATION-45-DAY.md).

## What's here for review now

| File | Contents | Count |
|---|---|---|
| [batches/seed-1.json](batches/seed-1.json) | The 6 initial posts per creator, published over the seeding days before day 1 (`day` 0, slots 1, 2 alternating) | 132 |
| [batches/days-01-02.json](batches/days-01-02.json) | Days 1 and 2 of the simulation, 2 posts per creator per day, following the plans | 88 |
| [batches/days-03-07.json](batches/days-03-07.json) | Days 3 to 7, 2 posts per creator per day, following the plans | 220 |
| [batches/days-08-14.json](batches/days-08-14.json) | Days 8 to 14, 2 posts per creator per day, following the plans | 308 |
| [plans/](plans/) | One 45-day editorial plan per creator, 90 rows each (day, slot, series or format, working title, angle) | 22 × 90 |
| [schedules.json](schedules.json) | Weekday and weekend posting windows per creator | 22 |

`approved_by` and `start_date` stay `null` in every batch file until the founder approves it. The loader refuses a batch without both.

## Review checklist (every post)

**Community Standards** ([interim 1.0](../../policies/interim-1.0/COMMUNITY-STANDARDS.md)), applied as strictly as to a member's post:

- [ ] No harassment, hate, threats, self-harm encouragement, sexual content or anything involving minors in an unsafe way (sections 1.1 to 1.6).
- [ ] No private information about anyone, real or composite (1.7).
- [ ] No impersonation of a person, creator, brand or Splitpost (1.8). Names in stories are generic roles ("my aunt", "a colleague"), never full names.
- [ ] No scams, giveaways, investment claims or financial promises (1.9).
- [ ] Not repetitive or formulaic (1.10), see the repetition checks below.
- [ ] **No mention of Connection Points, rewards, earning, Boost, simulated earnings or the Clique**, and nothing presenting points as money (1.11). Sample creators never ask to be followed or added.
- [ ] No promotion of any product, service or business, paid or not (1.12).
- [ ] Original text only; no quotations of songs, books, films or scripture beyond a few words (1.13).
- [ ] No harmful misinformation (1.15); factual statements (rules of a sport, a cooking temperature, what APR stands for) checked by the reviewer.

**Sample creator guardrails** (from the assessment matrix and the founder decisions):

- [ ] Reads as an everyday person, but claims no credential, qualification, job title, professional role, testimonial, income, follower count or achievement that a reader could rely on.
- [ ] No real people, brands, businesses, products, titles of works, real events or dates; places no more specific than "a lake town two hours away" or "the market near my place".
- [ ] No fabricated statistics, studies, percentages or "research shows".
- [ ] No medical, legal or financial advice. Health-adjacent posts (fitness, wellness) carry a "check with a health professional / stop if it hurts" line where they describe an activity; money posts explain terms and personal habits only.
- [ ] Topic guardrail in PERSONAS.md met for that creator.
- [ ] **High sensitivity (Health & wellness, Faith & Spirituality) and elevated (Family & parenting, Relationships & dating): second reviewer.** Wellness posts touching low mood include the 988 line. Faith posts welcome every tradition and none, never compare or rank beliefs, never ask anyone to believe or attend. Family posts: no children's names, faces, exact ages, schools or locations, and nothing that embarrasses a child. Relationships: nothing sexual, safety basics on dating posts, signposting where control or danger is mentioned.
- [ ] Member-facing questions are low-stakes and never ask for personal, identifying or sensitive information.
- [ ] Plan rows that build on member input ("member fridge challenge", "members' choice") are written only from real, public member comments, paraphrased without identifying anyone. If there are none, the creator picks the topic; never invent a member suggestion.

**Format:**

- [ ] 150 to 600 characters typically, never over 2,000 (the product limit). Length and structure vary across a creator's day and week.
- [ ] At most an occasional emoji; no hashtags; no links.
- [ ] `topic` is the creator's `int.*` id; `purpose` is one of the seven `pur.*` ids and fits the post.

## Repetition checks (every batch)

Automated, before a person reads anything, by `node scripts/sample-content-check.mjs` over every batch file at once (exit 1 lists each problem; also run by `npm test`):

1. Exact duplicate bodies across the whole inventory, not only the batch.
2. Near duplicates: word-trigram Jaccard similarity of every pair of posts in the inventory; anything above 0.2 is read side by side.
3. Openings: the first four words of every post; the same opening twice for different creators, or more than twice within one creator in a 7-day batch, is rewritten. Series labels ("Pantry Roll Call: …") are the only allowed repeat.
4. Banned patterns: points, rewards, earn, Clique, Splitpost, hashtags, percentages, "studies show", credential phrases, cure or treatment words, investment words, a list of common brand names.
5. Plan alignment: each post matches its plan row (series and working title) and no two rows in a plan share a title.

By hand, per creator per batch: read the creator's 14 posts in a row and look for the same structure (for example, three list posts in a row, or every question post ending the same way), the same anecdote retold, and drift in voice.

## Batch cadence

* **Batch size:** 7 days × 22 creators × 2 posts = **308 posts**.
* **Rolling buffer:** at least 7 days of approved posts ahead of the publishing date for every creator. The queue view alerts when a creator drops below 7 days.
* **Pilot start:** once the 132 seed posts and the first 14 days (616 posts, 748 in total) are approved. The founder then sets the start date.
* **Proposed batch sequence:**

| Batch | Days | Posts | Needed approved by |
|---|---|---|---|
| seed-1 | seeding days | 132 | before seeding starts |
| days-01-02 (drafted) | 1–2 | 88 | pilot start |
| days-03-07 (drafted) | 3–7 | 220 | pilot start |
| days-08-14 (drafted) | 8–14 | 308 | pilot start |
| days-15-21 | 15–21 | 308 | day 8 |
| days-22-28 | 22–28 | 308 | day 15 |
| days-29-35 | 29–35 | 308 | day 22 |
| days-36-42 | 36–42 | 308 | day 29 |
| days-43-45 | 43–45 | 132 | day 36 |

Total 2,112. Later batches are drafted from the plans, with room to react to what members actually responded to in the earlier weeks (the plans' member-question and member-suggestion rows depend on it).

* **Approval:** the reviewer edits or rejects individual posts; the founder sets `approved_by` and `start_date` on the batch file. A rejected post is replaced by a post on the same plan row before the batch is approved, so every creator still has exactly two per day.

## Self-review of seed-1 and days-01-02

**Automated checks** (at the time an inline Node script; now committed as `scripts/sample-content-check.mjs`, see below):

* Valid JSON; 132 seed posts and 88 day posts; 220 unique keys; 6 seed and 4 day posts for each of the 22 creators; seed posts alternate slots 1, 2; day posts cover day 1 and 2, slots 1 and 2, once each.
* Every `creator` is one of the 22 tx-0.2 interest ids, every `topic` is `int.<creator>`, every `purpose` is a valid `pur.*` id.
* No duplicate bodies; highest trigram similarity between any two posts is 0.04 (well below the 0.2 threshold).
* Lengths 143 to 616 characters, median about 360. None near the 2,000 limit.
* No banned patterns (after fixes listed below). No emoji, no hashtags, no links.
* All 22 usernames match `^[a-z0-9_]{3,30}$`, none reserved, all unique; all bios at most 160 characters.
* Each plan has 90 rows with no duplicate titles.
* Schedules: 22 creators, two windows each for weekdays and weekends, weekday and weekend patterns differ for every creator, and the two slots stay at least 4 hours apart in the worst case (slot 1 at the end of its window +40 minutes, slot 2 at the start of its window −40 minutes). No two windows of the same day type start within 5 minutes of each other. Nothing can publish before 05:00 or after 23:30.

**How I checked for repetition by hand:**

* Compared every seed post with all 90 rows of the same creator's plan, by shared key words. Where a seed told the same story or gave the same tip as a later row, I changed one of them (about 40 changes; for example Lin's "why restarting works", Hannah's "false friends" and "too old to learn", and Sam's "people at film night" now appear only as seed posts, and Kwame's first-pay-cheque story is told once).
* Compared openings across all 220 posts. Removed cross-creator repeats ("You don't have to…", "What's one small…", "What's the best…") and a pattern where several creators' day-1 posts began "part two" of a seed post. The only remaining repeated openings are series labels within one creator.
* Checked every day-1 and day-2 post against its plan row, and fixed rows where the post and the plan had drifted apart (seven creators).
* Read each creator's 10 posts in sequence for structure: each creator has a mix of a story, a practical post (usually one with a list), an explainer, a question and something light. Seed post 4 is the question for every creator, which is fine across creators but should not become a fixed slot in later batches.
* Replaced British words that read oddly for a Toronto default (lorry, kerb, jumper, flat, takeaway, torch) with Canadian usage, while keeping Canadian spelling (colour, neighbour).

**For the founder to look at:**

1. **Name change:** Raj Malhotra → Arjun Bhatt (@arjunatwork), because "Raj Malhotra" is the name of a famous recurring Hindi film character. Every name still needs the D10 search.
2. **No titles of works:** Film & TV, Gaming and Books & writing describe genres, craft and habits but never name a film, show, game, book or author, to stay clear of real people and brands. It keeps them safe but a little abstract. Decide whether public-domain classics may be named in later batches.
3. **Faith voice:** Daniel says he prays and writes "from my own tradition" without naming it, and every post leaves room for other traditions and none. Please confirm this voice (founder review is required by the matrix).
4. **Fictional first person:** posts say "I" and tell small personal stories (Tom's children, Ruth's mother, Kwame's housemate). The disclosure is the badge and profile line; the posts themselves never say they are fictional, except Ruth's bio and first post. Confirm this matches D12.
5. **Seasons and weekdays:** with no start date yet, plans and posts avoid weekdays, holidays and seasons, apart from a few mild rows (cold-weather layering, walking in the dark, a rain game). Once the start date is set, the next batches can be adjusted to the actual season.
6. **Facts to verify:** the soccer offside and throw-in explanations, the APR definition, the "puxar" false friend, the roasting temperature and timings, and the tech explanations are written to be accurate but general; a second pair of eyes on these is worthwhile.
7. **Member-dependent rows:** a few plan rows rely on members' replies (fridge challenges, members' choice sessions, requested dishes). If replies don't come, those rows fall back to the creator's own choice; they must never invent a member.
8. **Volume vs. review time:** the simulation estimate is about 45 seconds a post. These 220 posts are a fair sample of what that review looks like; the founder may want to time the first batch and adjust the cadence.

## Days 3 to 14: days-03-07 and days-08-14

Drafted for founder review: `approved_by` and `start_date` are `null` in both files, so the loader refuses them until the founder approves. Same schema, key pattern (`<creator>-dNN-<slot>`) and ordering as days-01-02. The batch split follows the cadence above (days-03-07 completes the first week, days-08-14 is the second).

**Counts.** 528 posts: 220 in days-03-07 and 308 in days-08-14. Every one of the 22 creators has 24 posts (10 and 14), exactly slot 1 and slot 2 on each of days 3 to 14, one post per plan row.

**Series continued**, each on its plan rows:

| Creator | Series instalments in days 3–14 |
|---|---|
| food (Rosa) | The One-Pan Plan (gnocchi, fish tray, bean skillet, one-pot pasta, gnocchi revisited); Leftover Rescue (chicken soup, stale bread, crispy rice, tomato paste); Pantry Roll Call (red lentils, eggs, frozen peas) |
| money (Kwame) | Payday Reset (naming accounts, weekly glance, weekend payday, two weeks of the spendable number); Small Leaks (delivery fees, free trials, commute snacks, bank fee); Money Words, Plainly (pay slip, emergency fund, interest, credit score) |
| tech (Lin) | Settings Worth Changing (text size, do not disturb, screen time, auto-brightness); Scam Spotter (toll text, locked account, fake prize, tech support call); Ask Lin (battery, overnight charging, noisy fan) |
| learning (Hannah) | Learning Log (numbers, two weeks in, first sentence, grammar wall); Method Test (speaking aloud, self-testing, music, diary); Curious Corner (sticky words, noun gender, how babies hear language, accents, untranslatable words) |
| music (Jules) | Track Diary (tempo, kitchen drums, first loop, bass line); Ten-Minute Practice (one chord, humming back, three notes, slow play-along); Listening Homework (count the instruments, where the song breathes, verse and chorus) |
| film (Sam) | Watch Like a Nerd (cuts, light, score, shot size, silence); Couch Verdict (bingeing, trailers, phones, rewatching); Genre Starter Kit (animation, black-and-white, gentle sci-fi) |
| comedy (Benny) | Small Injustices (cases three to seven); Benny vs. the Appliances (rounds two to five: microwave, fridge light, vacuum, smoke alarm); The Group Chat (sandwich debate, dinner planning, voice note, group photo) |
| gaming (Ayo) | Couch Co-op Night (first night, house rules, mixed-skill play, snacks); Short Games for Busy Weeks (puzzle chunks, walking games, deck-builders, two-week wrap-up); Cozy Mechanics (no timer, tidying, seasons, collecting) |
| art (Noor) | Ten-Minute Sketch (other hand, keys, shoe, fruit, plant, chair, hand); Sketchbook Confessions (boat shoe, two weeks of pages); Materials on a Budget (scrap paper, pencil grades) |
| style (Camille) | Ten Pieces, Thirty Outfits (outfits 1–15, the plain tee, a three-day bag); Care and Repair (de-pilling, hand-washing, hems, storing knits); Closet Questions (brown and grey, shoe count, repeats, trainers) |
| books (Elena) | Reading Habits (book in every bag, quitting, slumps, audiobooks); Writing Prompt (door, desk object, bus stop, smell, overheard dialogue, train window); Shelf Talk (poetry, essays, cozy mysteries) |
| fitness (Marcus) | Ten-Minute Floor Session (sessions two to six); Form Check (wall push-up, glute bridge, kneeling push-up); Rest Day Notes (rest days, walking, desk stretches, sleep) |
| sports (Diego) | Rec League Diaries (matches one to three and a summary); Rules, Explained (cards, knockout ties, tennis scoring, shot clock); Watching With Friends (snacks, explaining, occasional fans) |
| wellness (Grace) | Small Reset (breaths, warm water, desk stretch, water and window, something green); Walk Notes (five things, no headphones, same route, rain); Wind-Down (warm drink, lamps, tomorrow's list) |
| faith (Daniel) | Morning Stillness (one word, window, walking, starting again, listening, a lamp); Gratitude Notes (a wave, bread, teachers of kindness, rain); Questions Worth Sitting With (peace, kindness) |
| travel (Aiko) | Cheap Weekend Playbook (train line, food, one-night stays, free things); Pack Light (rolling, toiletries, shoes, comfort kit, warm layer); Tourist in My Own City (free museum day, sunrise, library, own walking tour) |
| family (Tom) | Morning Routine Lab (earlier alarm, one job each, no screens, what stuck); Small Wins (calm drive, packed bag, breakfast together, early exit); Dad Questions (five more minutes, lunches) |
| relationships (Imani) | Say It Kindly (thinking time, hurt feelings, asking for help, small annoyances, space); Friendship Files (yearly friend, groups, reconnecting, own notes, quiet group chat); Boundaries, Gently (no without a reason, weekends, phone-free time) |
| career (Arjun) | Interview Rehearsal (research, weakness, questions to ask, examples); First Job Field Notes (notebook, asking questions, office kitchen, email); Manager Decoder (one-to-ones, busy managers, priorities) |
| growth (Sofia) | Habit Starter (curtains, one page, shoes by the door, one-line diary, phone-free start, evening reflection); Page a Day (looking forward, calm, proud, letter to past self, values); The Look Back (week one, two weeks) |
| community (Kofi) | Easy Ways to Help (lost items, carrying shopping, paths, tools, thank-you notes, new neighbours); Neighbourhood Notebook (noticeboard, one pot, clean-up crew, bike fixer); Volunteer Basics (first shift, with a friend, saying no) |
| stories (Ruth) | Firsts (first home, bicycle, away from home, new-town friend, driving, garden); Small Kindnesses (knitting, umbrella, teacher, soup, shopkeeper's tab); Kitchen Table Stories (roast for twelve, jam, cards, radio, homework) |

**Checks run** (all pass on the full 748-post inventory):

* `node scripts/sample-content-check.mjs` (new, with tests in `scripts/sample-content-check.test.mjs`): JSON parses; batch fields present; keys unique across all four files and in the key pattern; topics `int.<creator>`, purposes valid `pur.*` ids; 6 seeds per creator; exactly slot 1 and slot 2 per creator per day, each day in one file; bodies 1 to 2,000 characters; no banned pattern (REVIEW check 4); no exact duplicates; highest word-trigram Jaccard similarity between any two posts in the inventory 0.147 (two of Marcus's routine posts that share the safety line), under the 0.2 threshold; no four-word opening shared by two creators or used more than twice by one (series labels excepted); every day post has a plan row; no plan repeats a title.
* The loader on staging (`scripts/db/sample-content-load.mjs`), run in a scratch copy with `approved_by` and `start_date` filled in and every other batch as `--prior`: both batches planned (220 and 308 posts), with no refusal. Tried with three trial start dates (a weekday, a Saturday, and one whose two weeks cross the change to daylight time). For each, every planned time falls inside the creator's weekday or weekend window in `schedules.json` on the right date, every creator has exactly two posts a day, and a creator's two posts are never less than 5 h 29 min apart. The committed files, with `null` approval, are refused as expected.
* By hand: no weekdays, holidays or seasons in the present tense (Ruth's past stories and Ayo's cow called Tuesday excepted); Canadian usage (parking lot, shopping cart, elevator, cookie, tires); no member is quoted, named or counted, and no post refers to replies that don't exist yet; every fitness post that describes an activity carries the "check with a health professional, stop if it hurts" line; wellness posts on mood, sleep or stress signpost to a health professional, and the "when to talk to a professional" post and Imani's "you deserve kind relationships" post carry the 988 line; dating posts carry the safety basics; money posts explain terms and point to a qualified, independent adviser or official sources; no titles, brands, teams or named places.

**Plan changes.** Two plan rows depended on member input that does not exist yet, so the posts use the creator's own material and the rows now say so: Rosa's day 13 slot 2 (her own gnocchi tweaks, inviting members' versions for later) and Imani's day 13 slot 2 (her own friendship notes). Three rows use Canadian words now (shopping cart, parking lot, elevator). Every plan's header links the new batches.

**For the reviewer to look at:** factual lines worth a second pair of eyes, in addition to the earlier list: the tennis score, yellow and red cards, knockout extra time and penalties, the 24-second shot clock, pencil grades (H and B), Portuguese noun gender and 'saudade', the pay slip, interest and credit score descriptions, overnight charging, travel insurance, the fish tray temperature (200°C, 400°F) and the one-pot pasta water ratio.

## Progress

| Stage | Posts | Status |
|---|---|---|
| Opening (seed-1) | 132 | drafted, awaiting founder approval |
| Days 1–2 (days-01-02) | 88 | drafted, awaiting founder approval |
| Days 3–7 (days-03-07) | 220 | drafted, awaiting founder approval |
| Days 8–14 (days-08-14) | 308 | drafted, awaiting founder approval |
| **Drafted so far** | **748 of 2,112** | opening 132 + days 1–14 (616) |
| Days 15–45 | 1,364 | not drafted |
