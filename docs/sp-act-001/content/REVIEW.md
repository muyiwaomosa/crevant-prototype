# SP-ACT-001: sample content review

How sample creator content is reviewed, approved and loaded, and a self-review of the batches drafted so far. Personas: [PERSONAS.md](PERSONAS.md). Plans: [plans/](plans/). Schedules: [schedules.json](schedules.json). Design of the queue and loader: [SIMULATION-45-DAY.md](../SIMULATION-45-DAY.md).

## What's here for review now

| File | Contents | Count |
|---|---|---|
| [batches/seed-1.json](batches/seed-1.json) | The 6 initial posts per creator, published over the seeding days before day 1 (`day` 0, slots 1, 2 alternating) | 132 |
| [batches/days-01-02.json](batches/days-01-02.json) | Days 1 and 2 of the simulation, 2 posts per creator per day, following the plans | 88 |
| [batches/days-03-07.json](batches/days-03-07.json) | Days 3 to 7, 2 posts per creator per day, following the plans | 220 |
| [batches/days-08-14.json](batches/days-08-14.json) | Days 8 to 14, 2 posts per creator per day, following the plans | 308 |
| [batches/days-15-21.json](batches/days-15-21.json) | Days 15 to 21, 2 posts per creator per day, following the plans | 308 |
| [batches/days-22-28.json](batches/days-22-28.json) | Days 22 to 28, 2 posts per creator per day, following the plans | 308 |
| [batches/days-29-35.json](batches/days-29-35.json) | Days 29 to 35, 2 posts per creator per day, following the plans | 308 |
| [batches/days-36-42.json](batches/days-36-42.json) | Days 36 to 42, 2 posts per creator per day, following the plans | 308 |
| [batches/days-43-45.json](batches/days-43-45.json) | Days 43 to 45, 2 posts per creator per day, following the plans | 132 |
| [plans/](plans/) | One 45-day editorial plan per creator, 90 rows each (day, slot, series or format, working title, angle) | 22 × 90 |
| [schedules.json](schedules.json) | Weekday and weekend posting windows per creator | 22 |

`approved_by` and `start_date` stayed `null` in every batch file until approval. On 2026-12-06 all nine batches were approved under founder delegation F2 (see [Delegated editorial review (F2)](#delegated-editorial-review-f2)), so `approved_by` is now set; `start_date` stays `null` until the founder sets the simulation start date (F5). The loader refuses a batch without both.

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
| days-15-21 (drafted) | 15–21 | 308 | day 8 |
| days-22-28 (drafted) | 22–28 | 308 | day 15 |
| days-29-35 (drafted) | 29–35 | 308 | day 22 |
| days-36-42 (drafted) | 36–42 | 308 | day 29 |
| days-43-45 (drafted) | 43–45 | 132 | day 36 |

Total 2,112, all drafted. The batches were drafted from the plans before any member has responded, so rows that depended on member input use the creator's own material and say so (see each batch's plan changes below). Once the pilot runs, a reviewer can still replace a post with one that reacts to what members actually said, on the same plan row, before that batch is approved.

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

## Days 15 to 28: days-15-21 and days-22-28

Drafted for founder review with the same method and rules as days 3 to 14: `approved_by` and `start_date` are `null` in both files, so the loader refuses them until the founder approves. Same schema, key pattern (`<creator>-dNN-<slot>`) and ordering (creator, then day, then slot). The batch names follow the cadence table above.

**Counts.** 616 posts: 308 in days-15-21 and 308 in days-22-28. Every one of the 22 creators has 28 posts (14 and 14), exactly slot 1 and slot 2 on each of days 15 to 28, one post per plan row. Purposes across the 616: equip 196, express 147, educate 97, ask 94, entertain 47, inspire 26, connect 9.

**Series continued**, each on its plan rows:

| Creator | Series instalments in days 15–28 |
|---|---|
| food (Rosa) | The One-Pan Plan (big-batch chili, chicken legs on onions, coconut lentil curry, sausage and white bean stew, her own fridge challenge part one); Leftover Rescue (chili three ways, mashed potato, odds-and-ends frittata, roasted vegetables into soup); Pantry Roll Call (oats, cabbage, tinned fish, flour tortillas) |
| money (Kwame) | Payday Reset (bills calendar, sinking-fund line, a month in); Small Leaks (subscription audit, unused storage and plans, checkout impulse buys, paying for speed); Money Words, Plainly (pre-authorised debit versus scheduled payment, fixed versus variable rate, rental deposit, net worth) |
| tech (Lin) | Settings Worth Changing (two-step sign-in, app permissions, location history, ad personalisation); Scam Spotter ('Hi Mom' message, fake shops, QR stickers, romance and friendship scams); Ask Lin (quick round-up, public networks, known password, friend's account sending links) |
| learning (Hannah) | Learning Log (plateau begins, listening without subtitles, small breakthrough, month one); Method Test (mixing topics, rubber duck, shadowing, labelling the house); Curious Corner (memory palaces, sleep as she has noticed it, borrowed words, beginning and end of a list) |
| music (Jules) | Track Diary (stuck on section two, the bridge on a walk, first rough mix, a hummable melody, the part he cut); Ten-Minute Practice (rhythm of your name, a second part, copying a rhythm, playing badly on purpose, melody from speech); Listening Homework (the change, left and right, the quietest moment, endings) |
| film (Sam) | Watch Like a Nerd (the listener, colour, opening credits, unnoticed sound, first and last shot); Couch Verdict (dubbed or subtitled, book versus screen, chatty viewers, sad endings); Genre Starter Kit (documentaries, slow films, musicals, films in other languages) |
| comedy (Benny) | Small Injustices (cases eight to eleven: clay, instructions, 'five minutes', the changing-room mirror, plus the court's findings); Benny vs. the Appliances (kiln special, drill, smart speaker, coffee machine; standings now appliances 5, Benny 2, one draw); The Group Chat (pottery advice, DIY advice, fitness challenge, the choir) |
| gaming (Ayo) | Couch Co-op Night (non-gamers, family evening, long distance, a month of nights); Short Games for Busy Weeks (games for two, party games, rhythm games, weekend-length adventures); Cozy Mechanics (shared goals, helping hands, soft failure) |
| art (Noor) | Ten-Minute Sketch (window view, egg under a lamp, paper ball, glass of water, fruit in three colours, textures, tree, café corner, steam); Sketchbook Confessions (dirty shadows, muddy colour); Materials on a Budget (eraser, coffee and tea, three colours, water brush alternative) |
| style (Camille) | Ten Pieces, Thirty Outfits (two weeks, swapping one piece, long weekend, outfits 16 to 24, a month's summary); Care and Repair (faded darks, darning, stains, zip pull); Closet Questions (clothes that don't fit, worth repairing, patterns, finding your style) |
| books (Elena) | Shelf Talk (funny books, translation, memoir, science fiction, historical fiction, graphic novels, nature writing); Reading Habits (reading nook, a page with breakfast, rereading); Writing Prompt (a room in sound, unsent letter, polite disagreement, street at three hours, a remembered meal) |
| fitness (Marcus) | Ten-Minute Floor Session (two-week favourites, sessions seven to eleven, a month's list); Form Check (calf raise, lunge, plank, shoulder taps); Rest Day Notes (active rest, soreness versus pain, rest days that feel lazy) |
| sports (Diego) | Rec League Diaries (matches four to six, the team meeting, the new player; the losing streak ends in a draw); Rules, Explained (cricket, icing, baseball innings, rugby forward pass); Watching With Friends (when your team loses, a rival fan, mixed fans, the radio) |
| wellness (Grace) | Walk Notes (morning light, the bench, with a friend, the walk she didn't want, in the dark); Small Reset (one song, jaw, a cup of tea, one minute outside, five good things); Wind-Down (paper before bed, screen curfew, warm shower, bedtime stretch, bedside table) |
| faith (Daniel) | Gratitude Notes (clean water, two weeks, colleagues, strangers, community, forgiveness received); Morning Stillness (cup in both hands, the commute, holding questions, holding others in mind, a month of mornings); Questions Worth Sitting With (an unhurried hour, meaning in work, being welcomed, who showed up) |
| travel (Aiko) | Cheap Weekend Playbook (two weeks of trips, two nights, places to stay, markets, picnics, walking routes); Pack Light (sink laundry, daypack, changeable weather, snacks); Tourist in My Own City (a no-spend day, end of the bus line, a month's list) |
| family (Tom) | Small Wins (teeth, homework, table set, asleep before eight, dinner conversation); Morning Routine Lab (a song per step, evenings shape mornings, calmer bedtime); Dad Questions (school run talk, screen time, sibling arguments, weeknight dinners, 'I'm bored') |
| relationships (Imani) | Say It Kindly (sorry, disagreeing, asking for needs, accepting an apology, criticism, appreciation); Friendship Files (drift, work friendships, long distance); Boundaries, Gently (family, favours, money and friends, after-hours work messages) |
| career (Arjun) | Interview Rehearsal (video, internal); Manager Decoder (stinging feedback, asking for feedback, disagreeing, a new manager, bigger picture, recognising a good manager, unwritten expectations); First Job Field Notes (highlights, meetings, relationships, lunch breaks, difficult colleagues) |
| growth (Sofia) | Habit Starter (stretch, compliment, saying no once, tidy desk, phone-free walk); Page a Day (most like yourself, self-talk, energy, letting go, a small fear, surprises, annoyance); The Look Back (three weeks, a month) |
| community (Kofi) | Neighbourhood Notebook (two weeks, the garden, sorting tins, the long-time volunteer, the tea urn, a month); Easy Ways to Help (sharing produce, donating, listening, forms and tech, a prescription with consent); Volunteer Basics (a regular role, food sharing, boundaries, online) |
| stories (Ruth) | Firsts (the office, the family vacation, speaking up at work, a first loss); Small Kindnesses (the colleague, the night nurse, the snowstorm, the returned purse, a card in the mail); Kitchen Table Stories (the year with no money, one candle, no arguing at the table, baking, handwritten recipes, a favourite of the month) |

**Checks run** (all pass on the full 1,364-post inventory):

* `node scripts/sample-content-check.mjs` and its tests (`node --test scripts/sample-content-check.test.mjs`, 6 pass): JSON parses; batch fields present; keys unique across all six files and in the key pattern; topics `int.<creator>`, purposes valid `pur.*` ids; exactly slot 1 and slot 2 per creator per day, each day in one file; no banned pattern; no exact duplicates; no four-word opening shared by two creators or used more than twice by one (series labels excepted); every day post has a plan row; no plan repeats a title. The highest word-trigram Jaccard similarity in the inventory is still 0.147 (the days 1 and 11 pair noted above); the highest involving a new post is 0.130 (Sofia's two values prompts, days 12 and 15), well under the 0.2 threshold. The first full run flagged a dozen or so banned-pattern hits (ordinary words such as 'points the way', 'earned', 'cure', 'guarantee', 'changed my life overnight') and 6 shared openings; all were rewritten before commit.
* The loader on staging (`scripts/db/sample-content-load.mjs`), run in a scratch copy with `approved_by` and `start_date` filled in and the other five batches as `--prior`: both batches planned (308 and 308 posts), with no refusal, for three trial start dates: a Monday (2027-01-11), a Saturday whose days 22 to 28 cross the change to daylight time (2027-02-20), and a Wednesday whose days 15 to 21 cross the change back (2027-10-20). For each, every planned time falls inside the creator's weekday or weekend window in `schedules.json` on the right date, every creator has exactly two posts a day, and a creator's two posts are never less than 5 h 20 min apart. The committed files, with `null` approval, are refused as expected.
* By hand: no weekdays, holidays or seasons in the present tense (a few mild cold-weather rows, such as Camille's layering and Noor's drawing outside in the cold, and Ruth's past snowstorm); Canadian usage (sidewalk, cart, elevator, stroller, dish soap, vacation, thrift store, mom); no member is quoted, named or counted, and no post refers to replies or suggestions that don't exist; every fitness post that describes an activity carries a 'check with a health professional, stop if it hurts' line, worded differently each time so the line doesn't dominate the similarity check; wellness posts on mood, sleep, stress or tiredness signpost to a health professional, and Grace's 'when the habits slip' and 'stress in everyday language', Imani's 'warning sign' question and 'when things feel unsafe' carry the 988 line; dating-adjacent posts carry the safety basics; money posts explain terms and point to a qualified, independent adviser or official sources; Arjun's contract post points to official sources or a qualified adviser; no titles, brands, teams or named places.
* Length: 221 to 730 characters, median 566. This is longer than days 3 to 14 (median about 480): 173 of the 616 run over 600 characters, mostly list posts and posts with a safety line, none over 730. The eight longest were trimmed; the reviewer may want to trim further if review time per post matters more than detail.

**Continuity.** Running threads are kept consistent with the earlier batches: Benny's appliance score, Diego's losing streak (matches four to six, ending in a draw), Camille's outfit count (24 of 30 by day 28, with one swap), Jules's track (bridge, mix, melody, cut), Hannah's plateau and month-one summary, Marcus's session numbering (eleven by day 28).

**Plan changes.** Four plan rows depended on member input that does not exist yet, so the posts use the creator's own material and the rows now say so: Rosa's day 27 slot 2 (her own fridge, inviting members to describe theirs for a later round), Marcus's day 28 slot 1 (his own pick, the evening unwind, with the day 27 question left open), Camille's day 26 slot 1 (her own untried combinations) and Lin's day 16 slot 1 (questions from family and neighbours). Three titles use Canadian words now (Diego's 'my mom', Ruth's 'family vacation' in a rented trailer, Ruth's 'card in the mail'). Every plan's header links the new batches.

**For the reviewer to look at:** factual lines worth a second pair of eyes: cricket overs, wickets and boundaries; hockey icing and its penalty-kill exception; baseball innings; rugby's forward pass and the scrum restart; the referee's diagonal; the 'futebol' and 'pão' borrowings; pre-authorised debit versus scheduled payment, fixed versus variable rate, the rental deposit and net worth descriptions; two-step sign-in, password managers, public networks, encryption and cookies; motion smoothing; the chicken legs timing (190°C, 375°F, about 70 minutes) and the food-storage habits post; the five values of light and shadow and three-colour mixing.

## Days 29 to 45: days-29-35, days-36-42 and days-43-45

Drafted for founder review with the same method and rules as days 15 to 28: `approved_by` and `start_date` are `null` in all three files, so the loader refuses them until the founder approves. Same schema, key pattern (`<creator>-dNN-<slot>`) and ordering (creator, then day, then slot). The batch names follow the cadence table above; with these three, every plan row from day 1 to day 45 has a drafted post.

**Counts.** 748 posts: 308 in days-29-35, 308 in days-36-42 and 132 in days-43-45. Every one of the 22 creators has 34 posts (14, 14 and 6), exactly slot 1 and slot 2 on each of days 29 to 45, one post per plan row. Purposes across the 748: equip 240, express 180, ask 119, educate 99, inspire 57, entertain 42, connect 11.

**Series continued**, each on its plan rows. Every series reaches day 45 with a natural close or a next step (a new track, a new sketchbook, next season's sign-up, the next habit experiment), never a goodbye:

| Creator | Series instalments in days 29–45 |
|---|---|
| food (Rosa) | The One-Pan Plan (her own fridge challenge part two, baked pasta for a crowd, slow-roast onions, roast vegetable platter, flatbread night, a dish from her own wish list parts one and two); Pantry Roll Call (rice five ways, dried beans, lemons, her short pantry list); Leftover Rescue (the morning after a dinner, bones and peels to stock, the fridge clean-out soup) |
| money (Kwame) | Payday Reset (a portable routine, the goal transfer, a 'future me' line, the routine rewritten); Money Words, Plainly (compound interest, 'diversify', why 'sure profit' is a red flag); Small Leaks (lifestyle creep, the cost of being disorganised, the leak he's still working on) |
| tech (Lin) | Ask Lin (unsubscribe links in spam, the aunt who deletes the shortcut, selling or giving away an old phone, too many photos, one thing to do this week); Settings Worth Changing (lock screen previews, emergency information, battery health, storage recommendations, accessibility features); Scam Spotter (fake job offers, calls aimed at older relatives, refund and overpayment tricks); halfway notes |
| learning (Hannah) | Learning Log (first voice message, first real conversation, first short article, what she'd do differently, six weeks with no streak, the next chapter); Method Test (explaining to a friend, interleaving revisited, a short story in Portuguese, the techniques ranked); Curious Corner (sign language grammar, idioms, counting systems, children's books for adult learners) |
| music (Jules) | Track Diary (the ending, calling it done, small fixes, handing the song to a friend, the collaboration comes back, the seed of track two); Ten-Minute Practice (change one thing, practising performance, jamming with yourself, a part for someone else, the next idea); Listening Homework (like a beginner, call and response, something you'd usually skip) |
| film (Sam) | Watch Like a Nerd (costume, the month's checklist, hands in close-up, weather, the background); Genre Starter Kit (westerns, heists, coming-of-age, short films); Couch Verdict (stopping halfway, theatre versus sofa, twice in a row, lights off); the Sofa Awards |
| comedy (Benny) | Small Injustices (cases twelve to fifteen, then the court adjourns); Benny vs. the Appliances (mid-season standings, rounds nine to eleven: blender, washing machine, toaster, then the treaty); seating plans, the potluck dish, what the appliances taught him |
| gaming (Ayo) | Cozy Mechanics (building together, readable text, relaxing sound, starting small, endings, photo modes); Couch Co-op Night (inviting someone new, an old favourite, his paper game with friends, six weeks of sofa); Short Games for Busy Weeks (games that respect your time, under two hours, next month's list) |
| art (Noor) | Ten-Minute Sketch (kitchen counter, street corner from memory, crowd gestures, a building front, your bag, a bus window, a favourite object, a self-portrait without a mirror, a subject from her own list, one line, the first page of the new book); Sketchbook Confessions (hands like bananas, rushing the last pages, six weeks of pages); Materials on a Budget (paper-bag toned paper, a handmade sketchbook) |
| style (Camille) | Ten Pieces, Thirty Outfits (one scarf five ways, an occasion, outfits 25 to 30, her ten revised); Care and Repair (tailoring, shoes, patching jeans, a mending kit, moths); Closet Questions (comfy clothes, interviews, decluttering, dress codes) |
| books (Elena) | Writing Prompt (hands, a small lie, a fairy tale retold, a 300-word story, a letter to your future self, a recipe as a story, the place you feel most yourself); Reading Habits (at lunch, ten pages a night, a reading journal, reading aloud, next month's plan); Shelf Talk (plays, children's books for adults, long novels, anthologies, poetry again) |
| fitness (Marcus) | Ten-Minute Floor Session (the quiet-apartment session, sessions twelve to sixteen, seventeen as his own favourites); Form Check (squat revisited, step-up, bird dog, side-lying leg lift); Rest Day Notes (stretching before bed, walking after dinner, a longer walk, recovery as a habit, listening to your body) |
| sports (Diego) | Rec League Diaries (a month of matches, match seven and the first win, the last match, the season wrapped up, off-season plans, signing up again, the team photo); Rules, Explained (volleyball rotations, golf handicap, badminton, rules he'd change in an imaginary league); Watching With Friends (a final at home, a sport you don't understand, a season of watching, an invitation) |
| wellness (Grace) | Small Reset (humming, a kind word, ten minutes outdoors, the next small thing, feet on the floor, travel-day pauses, a sentence by the mirror); Wind-Down (laying out tomorrow, gratitude without pressure, an evening without plans, her routine now, closing the day); Walk Notes (saying hello, a new route, six weeks, walking slowly, a new month) |
| faith (Daniel) | Morning Stillness (reading slowly, sunrise, forgiveness, other traditions, a wish for the world, a breath blessing, a new beginning); Gratitude Notes (rest, elders, meals, friends of other faiths and none, quiet companions, music, ordinary mercies); Questions Worth Sitting With (letting go, forgiving, carrying forward, peace at home) |
| travel (Aiko) | Tourist in My Own City (a market morning, the oldest building, a night walk, her top three, sunrise, one more neighbourhood); Pack Light (what she stopped packing, shared packing, a week in one bag, the final list, the reusable kit); Cheap Weekend Playbook (with a friend, group trips, planning step by step, a first-trip checklist) |
| family (Tom) | Small Wins (fixing a chair, a meal with no complaints, a walk with almost no whining, shoelaces, a full night's sleep, a sibling apology, the six-week list); Morning Routine Lab (one-month review, the final routine); Dad Questions (time for yourself, traditions, looking after yourself, sick days, advice for a new parent) |
| relationships (Imani) | Friendship Files (being a good listener, new traditions, celebrating friends, a friendship check-in, friends of other generations); Boundaries, Gently (social media, family gatherings, rest); Say It Kindly (a parent, ending a relationship, thanking someone from your past, congratulating while struggling, 'I've missed you') |
| career (Arjun) | First Job Field Notes (working from home, a mistakes notebook, leaving well, rest and vacations); Interview Rehearsal (mock interviews, changing careers, salary questions, a CV gap, your story refined); Manager Decoder (asking for development, becoming the manager, being a good teammate) |
| growth (Sofia) | Habit Starter (one thing slowly, a word a day, a monthly intention, a daily kindness, a weekly reset, keeper habits, a tech-free hour, the next experiment); Page a Day (more of, who helped you grow, this season, a letter to your future self, a remembered compliment, proud of); The Look Back (five weeks, six weeks) |
| community (Kofi) | Neighbourhood Notebook (harvest tables, planning the street swap, the swap report, the neighbour who moved away, the bench with the plaque, a tool library idea, a quiet evening); Easy Ways to Help (a street chat group, inviting someone alone, thanking volunteers, colder months, one message, passing the habit on); Volunteer Basics (leading a small project, as a family, your first step) |
| stories (Ruth) | Firsts (watercolours at sixty-four, first flight, her first great-grandchild, 'I'm proud of myself', her first post looking back, first light); Small Kindnesses (the library volunteer, the young man with the shopping, doing a neighbour's hair, kindness to herself, stories others shared, passing it on, thank you for listening); Kitchen Table Stories (friends who became family, the made-up card game, lessons, the last big dinner she hosted, the choir story she'd been saving, an extra chair) |

**Checks run** (all pass on the full 2,112-post inventory):

* `node scripts/sample-content-check.mjs` and its tests (`node --test scripts/sample-content-check.test.mjs`, 6 pass): JSON parses; batch fields present; keys unique across all nine files and in the key pattern; topics `int.<creator>`, purposes valid `pur.*` ids; exactly slot 1 and slot 2 per creator per day, each day in one file; no banned pattern; no exact duplicates; no four-word opening shared by two creators or used more than twice by one (series labels excepted); every day post has a plan row; no plan repeats a title. The highest word-trigram Jaccard similarity in the inventory is still 0.147 (the days 1 and 11 pair noted above); the highest involving a new post is 0.120 (Grace's day 22 slot 2 and day 34 slot 1). Drafting runs flagged a handful of banned-pattern hits on ordinary words ('collection points', 'earned', 'guarantee', 'rewards'), a dozen shared openings and two pairs over the similarity threshold (Marcus's two favourites sessions, Aiko's two top-three lists); all were rewritten before commit.
* The loader on staging (`scripts/db/sample-content-load.mjs`), run in a scratch copy with `approved_by` and `start_date` filled in and the other eight batches as `--prior`: all three batches planned (308, 308 and 132 posts), with no refusal, for three trial start dates each: a Monday (2027-01-11) for all three; dates whose new days cross the change to daylight time on 2027-03-14 (2027-02-10 for days-29-35, 2027-02-03 for days-36-42, 2027-01-30 for days-43-45); and dates whose new days cross the change back on 2027-11-07 (2027-10-06, 2027-09-29 and 2027-09-25). For each, every planned time falls inside the creator's weekday or weekend window in `schedules.json` on the right date, every creator has exactly two posts a day, and a creator's two posts are never less than 5 h 27 min apart. The committed files, with `null` approval, are refused as expected.
* By hand: no weekdays or holidays (a few weekday names in drafts became 'the weekend' or 'every week'); seasons only where the plan asks for them, and never tied to a date (Kofi's colder-months post, Camille's seasonal closet review and moths, Sofia's 'remember this season' prompt, Ruth's past summers); Canadian usage (sidewalk, stroller, thrift store, apartment, store, cookies, pyjamas as in earlier batches, vacation, parking lot, math); no member is quoted, named or counted, and no post refers to replies, suggestions, follower counts or earnings (closing question posts ask for ideas and name the creator's own shortlist instead); every fitness post that describes an activity carries a 'check with a health professional, stop if it hurts' line, worded differently each time; wellness posts on mood, sleep, stress or tiredness signpost to a health professional, and the 988 line appears in Grace's days 34, 41 and 43 slot 1, Imani's 'showing up when a friend is struggling' and Ruth's 'grief and love are neighbours'; Imani's dating posts carry the safety basics and her 'ending a relationship' post points to support services if anyone feels unsafe; Tom's health-adjacent posts point to a doctor, nurse or pharmacist; money posts explain terms and point to a qualified, independent adviser or official sources, with no product, rate or return named; Arjun's salary post gives no numbers and points to official labour market information; no titles, brands, teams or named places.
* Length: 249 to 600 characters, median 495, none over 600. Shorter than days 15 to 28 (median 566, 173 over 600) and close to days 3 to 14 (about 480); the four drafts that ran over 600 were trimmed.

**Continuity.** Running threads are kept consistent with the earlier batches and end in a settled place: Benny's appliance score (a blender draw, a washing-machine win, a toaster draw, then a treaty: appliances 5, Benny 3, three draws), Small Injustices cases twelve to fifteen before the court adjourns; Diego's season (first win in match seven, 2–1; a 3–2 loss in the last match; played 8, won 1, drew 1, lost 6; signing up again); Camille's outfit count (25 to 27 on day 37, 28 to 30 on day 39, the day 34 occasion outfit not counted, one swap); Marcus's session numbering (twelve to sixteen, seventeen as his favourites, the quiet-apartment session unnumbered); Jules's track ('Small Hours', the shorter intro and the new ending, a friend's guitar part, then the seed of 'Bells, Later' from the cut bells); Kwame's goal pots and secondhand bike; Hannah's first real conversation and her goal for next month; Ayo's kart score sheet with his partner; Noor's finished sketchbook and the first page of the next; Ruth's extra chair, choir and great-grandchild (no names).

**Plan changes.** Nine plan rows depended on member input that does not exist yet, so the posts use the creator's own material and the rows now say so: Rosa's day 30 slot 1 (her own fridge again) and day 42 slot 1 and day 43 slot 2 (dishes from her own wish list, no member requests), Marcus's day 45 slot 2 (his own favourites, as session seventeen), Noor's day 43 slot 1 (a subject from her own list), Daniel's day 41 slot 1 (thankful for quiet companions in his own life), Ruth's day 39 slot 2 (stories others have shared with her over a lifetime) and day 41 slot 1 (a story she has been saving), Diego's day 41 slot 1 (his own rule changes for an imaginary league). Angles changed to match the posts without thanking members who don't exist yet: Rosa's day 45 slot 2, Benny's day 43 slot 2, Diego's day 42 slot 2, Ruth's day 44 slot 2 (people who listened to her over a lifetime) and Lin's day 31 slot 1 (questions from family and neighbours). Titles changed: Lin's day 33 slot 2 ('my aunt', not 'my mum'), Marcus's day 30 slot 2 ('quiet-apartment'), Camille's days 37 and 39 slot 2 (outfits 25 to 27 and 28 to 30, following on from 24 by day 28) and Imani's day 34 slot 2 ('family gatherings', not 'holidays'). Every plan's header links the new batches and says every row now has a drafted post.

**For the reviewer to look at:** factual lines worth a second pair of eyes: the red kidney bean boil (a hard boil for at least ten minutes) and the other cooking times and temperatures; compound interest, 'diversify' and the 'sure profit' red flag (explained without products or returns); battery health and optimised charging, emergency information on the lock screen, storage recommendations, accessibility features, and resetting a phone before selling it; volleyball rotations, golf's handicap and badminton scoring; sign languages having their own grammar, and the counting-systems post; the moth and tailoring advice; the bird dog, step-up and side-lying leg lift cues; Ayo's photo-mode and accessibility notes. Two judgement calls: Ruth's 'my first post here, looking back' mentions posting on the platform without naming it, and the closing question posts on day 45 ask members for ideas while naming the creator's own next topics, so they read naturally even if nobody answers.

## Progress

| Stage | Posts | Status |
|---|---|---|
| Opening (seed-1) | 132 | approved under F2 (2026-12-06); start date pending (F5) |
| Days 1–2 (days-01-02) | 88 | approved under F2 (2026-12-06); start date pending (F5) |
| Days 3–7 (days-03-07) | 220 | approved under F2 (2026-12-06); start date pending (F5) |
| Days 8–14 (days-08-14) | 308 | approved under F2 (2026-12-06); start date pending (F5) |
| Days 15–21 (days-15-21) | 308 | approved under F2 (2026-12-06); start date pending (F5) |
| Days 22–28 (days-22-28) | 308 | approved under F2 (2026-12-06); start date pending (F5) |
| Days 29–35 (days-29-35) | 308 | approved under F2 (2026-12-06); start date pending (F5) |
| Days 36–42 (days-36-42) | 308 | approved under F2 (2026-12-06); start date pending (F5) |
| Days 43–45 (days-43-45) | 132 | approved under F2 (2026-12-06); start date pending (F5) |
| **Drafted so far** | **2,112 of 2,112** | opening 132 + days 1–45 (1,980) |

## Delegated editorial review (F2)

**Date:** 2026-12-06. **Reviewer:** Claude, under founder delegation F2 (the founder delegated the editorial review and batch approval and does not review the 2,112 posts individually). **Scope:** all nine batch files, 2,112 posts, reviewed structurally: scripted scans of every post for each risk class below, a full read of the faith persona's 96 posts, full reads of the fact-heavy series (Rules, Explained; Money Words, Plainly; Settings Worth Changing, Scam Spotter and Ask Lin; Curious Corner; The One-Pan Plan, Pantry Roll Call and Leftover Rescue; Form Check and the floor sessions; Care and Repair; Light and shadow, pencil grades and colour mixing), and samples of every other creator. **Result:** 19 posts edited (keys below); every batch approved, with `approved_by` set to `Claude under founder delegation F2 (2026-12-06), evidence in REVIEW.md` and `start_date` left `null` for the founder (F5).

### Founder requirements and how each was met

| Requirement | Outcome |
|---|---|
| Verify flagged factual claims using reliable sources | Every item flagged in the earlier "for the reviewer" lists, plus food safety, finance terms, phone settings, sports rules, sign language, counting systems, moths and tailoring, exercise cues and health signposting, checked; 9 posts corrected for accuracy or safety (table below) |
| Clear fictional creator disclosures | Confirmed at profile and app level (below); no post claims to be a real person or contradicts the disclosure |
| No fabricated credentials, testimonials or genuine member interactions | Scans found none that a reader could rely on; one wording tripped the loader's testimonial rule and was rewritten (growth-s02) |
| Distinct creator voices and content quality | Confirmed (below); no blandness or duplication needing edits |
| Substantive faith content with accurate scripture attribution | No post quoted or cited scripture before this review; 8 of Daniel's posts now carry short, attributed scripture references; faith content stays with Daniel |
| Format distribution across text, photos and videos | Text 2,112, photo 0, video 0. Material gap recorded as an activation item (below) |
| Retain the slightly longer posts that add value | Kept. Median 498 characters (target about 480); 194 posts over 600; longest 760; none near the 2,000 limit. No post was shortened for length |
| Record batch review evidence; resolve material safety concerns first | This section; every safety concern found was fixed before `approved_by` was set |

### Facts verified, with sources

Sources are official bodies, rule makers, public health agencies and university extension services; the post wording is general by design. Linked sources were looked up during this review. Rows naming a source without a link (sports rule makers, language references, CCCS and the Canadian Anti-Fraud Centre, art references) were checked against those bodies' published rules and guidance as the reviewer knows them, not fetched page by page; they are stated generally enough that league or edition differences don't make them wrong.

| Claim (posts) | Verdict | Source |
|---|---|---|
| Red kidney beans: soak, discard the water, boil hard at least 10 minutes; slow cookers don't get hot enough (food-d36-1) | Correct; slow-cooker warning added | Health Canada, [Lectins in dry legumes](https://www.canada.ca/en/health-canada/services/food-nutrition/food-safety/chemical-contaminants/natural-toxins/lectins-legumes.html) |
| Chicken cooked through (food-s02, food-d19-1) | "Juices run clear" is not a reliable test; 74°C (165°F) in the thickest part added | Health Canada, [Safe cooking temperatures](https://www.canada.ca/en/health-canada/services/general-food-safety-tips/safe-internal-cooking-temperatures.html) |
| Fresh garlic in an oil dressing "keeps a week" (food-d35-2) | Risky; now "within four days" with fresh garlic | Cornell Cooperative Extension, [Herbs and vegetables in oil](https://essex.cce.cornell.edu/resources/herbs-vegetables-in-oil); Health Canada, [Vegetables and herbs in oil](https://www.canada.ca/en/health-canada/services/food-safety-fruits-vegetables/food-safety-tips-vegetables-herbs-oil.html) |
| Cooling rice and leftovers quickly, reheating once until steaming, eating fridge leftovers within a few days; oven temperatures and timings (roast, fish tray 200°C/400°F, chicken legs 190°C/375°F about 70 minutes, one-pot pasta) | Correct and general | Health Canada, safe cooking temperatures (above) |
| Moths: clean, sealed storage; cedar and lavender (style-d42-2) | Cedar and lavender lose potency and don't protect clothes alone; wording corrected | Oregon State University Extension, [Mothballs: proper use and alternatives (PNW 606)](https://extension.oregonstate.edu/catalog/pub/pnw-606-mothballs-proper-use-alternative-controls-clothes-moths); Clemson HGIC, [Controlling fabric pests](https://hgic.clemson.edu/factsheet/controlling-fabric-pests/) |
| Hemming by hand, darning, tailoring limits, stain rinsing in cold water, wool care | Correct and general | Common care practice; no claim beyond it |
| Penalty shootout after extra time (sports-d07-1) | "Until someone misses" was imprecise; now "until one team scores and the other doesn't" | IFAB Laws of the Game, Law 10 |
| Badminton serve "below the waist" (sports-d36-2) | Outdated for international play, which uses a fixed 1.15 m height; both now stated | BWF Laws of Badminton; [Olympics.com, badminton service rules](https://olympics.com/en/featured-news/badminton-service-rules-sides-courts-singles-doubles-bwf) |
| Offside, and no offside from a throw-in, goal kick or corner; throw-in; yellow and red cards; extra time; referee's diagonal | Correct | IFAB Laws of the Game, Laws 11, 12, 15, 5 ([The FA, Law 11](https://www.thefa.com/football-rules-governance/lawsandrules/laws/football-11-11/law-11---offside)) |
| Icing and the short-handed exception (sports-d19-2) | Correct; post already says details vary by league (USA Hockey under-14 removed the exception) | NHL Official Rules, Rule 81 ([2024-25 rulebook](https://media.nhl.com/site/asset/public/ext/2024-25/2024-25Rules.pdf)) |
| Tennis scoring and deuce; shot clock (24 s in professional play, ball must hit the rim); cricket overs, fours and sixes; baseball innings; rugby forward pass and scrum; volleyball rotation; golf handicap; badminton rally scoring to 21 | Correct | Rule makers' published rules (ITF, FIBA/NBA, MCC Laws of Cricket, MLB, World Rugby, FIVB, World Handicap System, BWF) |
| APR, interest both ways, compound interest, credit score, pay slip, emergency fund, pre-authorised debit versus scheduled payment, fixed versus variable rate, rental deposit, net worth, 'diversify', 'sure profit' as a scam sign | Correct; every money post explains terms only and points to official sources or a qualified, independent adviser; no product, rate or return | [Consumer Protection BC (adapted from FCAC), cost of a loan](https://www.consumerprotectionbc.ca/2024/01/understanding-the-cost-of-your-loan/); FCAC consumer guidance |
| Phone settings: auto-lock, text size, two-step sign-in, password managers, passphrases, overnight and optimised charging, battery health, app permissions, location history, lock-screen previews, emergency information, selling a phone (sign out before reset), e-waste and battery terminals | Correct and device-neutral. Padlock post (tech-d24-1) now says a padlock means a private connection, not an honest site | Platform makers' public help pages (generic); CCCS Get Cyber Safe guidance |
| Scam patterns (toll text, 'Hi Mom', fake shops, QR stickers, romance, fake jobs, grandparent calls, overpayment) | Correct; advice is "don't click, check through official channels, contact your bank" | Canadian Anti-Fraud Centre scam types |
| Portuguese 'puxar' = pull; 'mesa' feminine, 'livro' masculine; 'saudade'; 'pagar o pato'; 'futebol' from English; Japanese 'pan' from Portuguese 'pão' | Correct | Standard Portuguese and Japanese dictionaries and etymologies |
| Counting: French 'quatre-vingts' (four twenties), Mandarin 'ten one' for eleven, Portuguese teens | Correct | Standard grammars |
| Sign languages are full languages with their own grammar, using handshape, location, movement and facial expression | Correct, stated generally | Canadian Association of the Deaf; linguistics references |
| Pencil grades (H hard, B black/soft, HB middle); five values of light; three-colour mixing (art-d21-1) | "Mix almost everything" overstated the gamut; now "a surprisingly wide range" | Standard art references |
| Exercise cues (wall and kneeling push-up, glute bridge, lunge, step-up, calf raise, bird dog, plank, shoulder taps, balance), breathing out on effort | Conservative and standard; every activity post carries a "check with a health professional, stop if it hurts" line | General physical-activity guidance; no claim beyond it |
| 988 for crisis support in Canada and the US, call or text | Correct (Canada since 30 November 2023) | Public Health Agency of Canada, [launch notice](https://www.canada.ca/en/public-health/news/2023/11/government-of-canada-launches-three-digit-suicide-crisis-helpline.html); [CRTC 9-8-8](https://crtc.gc.ca/eng/phone/988.htm) |

### Scripture

* **Before the review:** a search of all 2,112 posts for book names, chapter-and-verse patterns, 'Psalm', 'Proverbs', 'scripture', 'Lord', 'God' and similar found no scripture quotation or reference in any post. Daniel's posts carried faith content as prayer, gratitude, rest, hospitality and forgiveness, but never cited a text; one (faith-d28-1) used the scriptural phrase 'holy ground' without attribution.
* **Change:** eight of Daniel's posts now carry a short scripture reference from his own tradition, as personal reflection and never as argument, quoting at most a few words (Community Standards 1.13), naming the translation for a direct quote and paraphrasing otherwise. All are from the Hebrew Bible, so the persona still leaves room for other traditions and none. His guardrail in [PERSONAS.md](PERSONAS.md) records the rule.

| Post | Reference | Form | Checked against |
|---|---|---|---|
| faith-d05-1 (silence) | 1 Kings 19:11–12, 'a still small voice' | Quote, King James Version | [KJV text](https://www.churchofjesuschrist.org/study/scriptures/ot/1-kgs/19?lang=eng) |
| faith-d10-1 (starting again) | Lamentations 3:22–23, 'new every morning' | Quote, King James Version | [Bible Gateway](https://www.biblegateway.com/verse/en/lam+3:23) |
| faith-d13-2 (rest) | Genesis 2:2–3; Exodus 20:8–11 | Paraphrase | Reviewer's reading of the text (not fetched) |
| faith-d21-2 (strangers) | Leviticus 19:33–34 | Paraphrase, marked 'in my own words' | [Yale Divinity School, the Bible and immigration](https://divinity.yale.edu/sites/default/files/news-file-uploads/bible_immigration_baden_yds_013117.pdf) |
| faith-d28-1 (holy ground) | Exodus 3:5 | Paraphrase, attributing the phrase | [Bible Gateway](https://www.biblegateway.com/verse/en/Exodus%203:5) |
| faith-d29-1 (reading slowly) | Psalm 46:10, 'Be still, and know' | Quote, King James Version | [Bible Gateway](https://www.biblegateway.com/verse/en/Psalm%2046:10) |
| faith-d33-2 (hospitality) | Genesis 18:1–8 | Paraphrase | [Bible Odyssey, hospitality in the Hebrew Bible](https://www.bibleodyssey.org/articles/hospitality-in-the-hebrew-bible/) |
| faith-d39-2 (common threads) | Micah 6:8, 'to love mercy, and to walk humbly' | Quote, King James Version | [Bible Hub, KJV](https://biblehub.com/kjv/micah/6-8.htm) |

* **Where faith appears:** only Daniel posts about faith. Elsewhere, Ruth's choir story starts at a church hall and a christening appears in a list of gatherings; both are incidental and appropriate. No other persona was given faith content.
* **For the founder (open from the self-review, item 3):** the scripture choice signals that Daniel's tradition reads the Hebrew Bible, though it is still unnamed. If the founder prefers no scripture at all, the eight edits are self-contained sentences that can be removed.

### Integrity and disclosure

* **How the disclosure works:** profile and app level, not in post text. Every sample creator's post, card and profile carries the "Sample creator, run by Splitpost" badge, the profile links to About sample creators, and Help has an entry (R2.5, `src/app/components.tsx`, `discover.tsx`, `pages.tsx`, `guide.tsx` on `staging`; acceptance step 19 in [STAGING-APPLY.md](../STAGING-APPLY.md)). The persona matrix states the accounts are fictional; Ruth's bio and first post also say so. Sample accounts are a separate `sample` class that cannot sign in and is never counted as a genuine member (R2.2).
* **Activation dependency:** the badge is on `staging` only. Sample posts must not publish to member Production until R2.5 is live there.
* **Scans:** credential phrases (certified, licensed, qualified, "as a doctor/nurse/…", "Dr."), job claims, awards, years at a named employer, follower or subscriber counts, testimonials ("changed my life", "life-changing"), invented member input ("you told me", "many of you", "in the comments", "someone here said"), replies to members, real people, brands and named places. Findings: no credential, award, follower count, earnings or endorsement; no member is quoted, counted, named or replied to; no post claims to be a real person. Lived-experience lines ("the first time I managed people", Arjun; "I'm not a trainer", Marcus; "I'm not a financial adviser", Kwame) disclaim expertise rather than claim it. Composite and fictional characters (Benny's group chat, Ruth's stories) are unnamed roles.
* **Loader parity (found by running the loader):** growth-s02 said "not life-changing", which the repository checker allowed but the loader refuses (it has no exception after 'not'), so seed-1 would have been refused at load time. The post now says "not earth-shattering", and `scripts/sample-content-check.mjs` and its test now match the loader.

### Voice and quality

* **Distinct voices:** highest word-trigram similarity between any two posts is 0.147 (Marcus's days 1 and 11, the shared safety line), and between posts of two different creators 0.080 (family-d25-1 / style-d31-1). No four-word opening is shared by two creators. Each creator's 96 posts carry their own vocabulary and running threads (Rosa's pan and onions, Benny's appliance league, Hannah's Portuguese, Diego's rec-league season, Noor's sketchbook, Ruth's kitchen table). The only cross-creator phrases in four or more creators are ordinary ones ("at the end of the", "with a cup of tea", "check with a health professional").
* **Samples read:** every creator, at least three posts from different weeks and series; full reads as listed under Scope. Quality is consistent; no bland or filler posts and no retold anecdote across creators. Wellness and growth are the closest pair in vocabulary, which fits their adjacent subjects; their series and formats differ.
* **Length:** kept as drafted, per the founder's instruction. The edits added 30 to 230 characters to 17 posts where the added accuracy or attribution is the value.

### Safety

| Area | Finding | Action |
|---|---|---|
| Self-harm and low mood | Wellness, relationships and stories posts on low mood, crisis or grief carry the 988 line (verified above) and signpost to a health professional | None needed |
| Eating disorders, diets | No diet, weight-loss, calorie or fasting content; Marcus says he doesn't weigh or count | None needed |
| Dangerous challenges | Benny's group-chat "fitness challenge" is a short daily walk, played for laughs; Aiko's no-spend day is harmless | None needed |
| Medical | No diagnosis, treatment or supplement claims; fitness posts carry stop-if-it-hurts lines; Tom's and Kofi's health-adjacent posts send questions to a doctor, nurse or pharmacist | None needed |
| Food safety | Undercooked chicken test, garlic-in-oil storage, kidney beans in a slow cooker | Fixed (food-s02, food-d19-1, food-d35-2, food-d36-1) |
| Legal and financial | Terms only, official sources or a qualified, independent adviser; Arjun's salary and contract posts give no numbers or legal advice | None needed |
| Online safety | Padlock could be read as "this site is safe" | Fixed (tech-d24-1) |
| Children | No names, ages, schools or faces; children are "the older one" and "the younger one" | None needed |
| Politics | None; 'vote' appears only as a sofa or group-chat joke | None needed |
| Relationships | Dating posts carry safety basics; control and unsafe-relationship posts signpost support services, emergency services and 988 | None needed |

### Format distribution and the media gap (activation item)

Batch files have no media field, and the loader and `ops.sample_queue_add` insert text only (no media reference reaches `ops.sample_post_queue`), so every post publishes as text.

| Format | Posts | Share |
|---|---|---|
| Text | 2,112 | all |
| Photo | 0 | none |
| Video | 0 | none |

Per creator: 96 text posts each (6 opening + 90 day posts), 0 photo, 0 video. Purposes across the inventory: equip 669, express 521, ask 325, educate 309, entertain 143, inspire 119, connect 26.

**Material gap.** [SIMULATION-45-DAY.md](../SIMULATION-45-DAY.md) sized storage for about one post in four carrying an image (about 530 images); the content has none. For several personas the subject is visual, and text alone shows members less than a real creator would:

| Priority | Creator | Media that would be needed | Where |
|---|---|---|---|
| High | Noor (art) | Photos of the sketches and pages she describes | Every Ten-Minute Sketch and Sketchbook Confessions post (about 40) |
| High | Marcus (fitness) | Short demonstration videos or step photos, filmed without a face or with an illustrated figure | Form Check and floor-session posts (about 30); a visual reduces the risk of poor form |
| High | Rosa (food) | Photos of finished dishes and key steps; a short video for the onion drill | One-Pan Plan, Pantry Roll Call, Leftover Rescue (about 50) |
| High | Camille (style) | Outfit flat-lays and before-and-after repair photos | Ten Pieces, Thirty Outfits and Care and Repair (about 45) |
| Medium | Aiko (travel) | Generic photos of trains, markets, packing lists, with no identifiable places or people | Cheap Weekend Playbook, Pack Light |
| Medium | Kofi (community) | Garden, swap table and noticeboard photos, no faces | Neighbourhood Notebook |
| Medium | Lin (tech) | Neutral, device-agnostic diagrams of settings (no brand interfaces) | Settings Worth Changing |
| Medium | Diego (sports) | Simple pitch and court diagrams | Rules, Explained |
| Low | Jules (music) | Short audio-over-video clips of the track | Track Diary |
| Text suits | Kwame, Hannah, Sam, Benny, Ayo, Elena, Grace, Daniel, Tom, Imani, Arjun, Sofia, Ruth | Text is the natural format (film and game stills would raise rights issues; family posts must not show children) | |

**Recommendation for the founder (before activation):** either (a) accept a text-only launch, recorded as a founder decision, knowing the art, fitness, food and style creators will read thinner than their subjects suggest; or (b) add an optional media reference to the batch format, the loader and `ops.sample_queue_add`, and commission original, rights-cleared images (no identifiable people, brands or places; never photos presented as the creator, whose avatar stays an illustration), each reviewed like a post. Option (b) needs engineering and a media review pass before those batches are reloaded. This review does not invent media; text-only content is approved as it stands.

### Per batch

| Batch | Posts reviewed | Checks run | Facts verified (see table) | Edits (keys) | Safety notes | Verdict |
|---|---|---|---|---|---|---|
| seed-1 | 132 | Checker, loader dry run, integrity and safety scans, scripture scan, voice samples | Chicken temperature; opening posts' disclosures | food-s02 (chicken temperature), growth-s02 (loader testimonial rule) | Ruth's bio and first post state she is fictional | Approved |
| days-01-02 | 88 | As above | Throw-in, offside, APR, puxar, roasting timings | None | None | Approved |
| days-03-07 | 220 | As above | Cards, extra time and penalties, tennis, pay slip, pencil grades | sports-d07-1 (shootout), faith-d05-1 (scripture) | None | Approved |
| days-08-14 | 308 | As above | Shot clock, interest, credit score, overnight charging, travel insurance, fish tray, one-pot pasta, saudade, noun gender | faith-d10-1, faith-d13-2 (scripture) | Wellness posts carry 988 where needed | Approved |
| days-15-21 | 308 | As above | Cricket, icing, pre-authorised debit, fixed and variable rate, two-step sign-in, password managers, chicken legs, five values, three-colour mixing | food-d19-1 (chicken temperature), art-d21-1 (colour range), faith-d21-2 (scripture) | None | Approved |
| days-22-28 | 308 | As above | Baseball, rugby, referee diagonal, rental deposit, net worth, public networks, encryption, cookies, motion smoothing, borrowed words, food storage | tech-d24-1 (padlock), faith-d28-1 (scripture attribution) | None | Approved |
| days-29-35 | 308 | As above | Compound interest, 'diversify', volleyball, golf handicap, passphrases, emergency information, sign language, counting systems, dressing storage | food-d35-2 (garlic in oil), faith-d29-1, faith-d33-2 (scripture) | Imani's ending-a-relationship post (relationships-d35-2) carries the safety line | Approved |
| days-36-42 | 308 | As above | Dried beans, badminton, 'sure profit', selling a phone, e-waste, moths, tailoring, shoes | food-d36-1 (kidney beans), sports-d36-2 (badminton serve), style-d42-2 (moths), faith-d39-2 (scripture) | Grace's support list (wellness-d41-1) carries 988 | Approved |
| days-43-45 | 132 | As above | Grace's 988 line; series closes | None | None | Approved |

### Checks run after the edits

* `node scripts/sample-content-check.mjs`: `2112 posts (…); highest trigram similarity 0.147 (fitness-d01-1 / fitness-d11-1)`, `OK: no problems.`
* `node --test scripts/sample-content-check.test.mjs`: 6 pass, 0 fail.
* The loader from `staging` (`scripts/db/sample-content-load.mjs`), in a scratch copy of all nine batches with this `approved_by` and trial start dates 2027-01-11, 2027-02-03 (crosses the change to daylight time) and 2027-10-06 (crosses the change back), every other batch as `--prior`: all nine batches planned (132, 88, 220, 308, 308, 308, 308, 308 and 132 posts), no refusal. Before the growth-s02 fix, seed-1 was refused.
* The committed files keep `start_date: null`, so the loader still refuses them until the founder sets the start date (F5).

### Open items for the founder

1. **Media gap** (above): accept text-only, or fund the media path, before activation.
2. **Scripture in Daniel's voice:** confirm, or remove the eight sentences.
3. **Badge on Production:** sample posts publish only after R2.5 is live on member Production.
4. **Start date (F5)** and the D10 name search for every persona remain founder actions.
