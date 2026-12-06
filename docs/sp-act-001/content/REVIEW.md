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
| days-15-21 (drafted) | 15–21 | 308 | day 8 |
| days-22-28 (drafted) | 22–28 | 308 | day 15 |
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

## Progress

| Stage | Posts | Status |
|---|---|---|
| Opening (seed-1) | 132 | drafted, awaiting founder approval |
| Days 1–2 (days-01-02) | 88 | drafted, awaiting founder approval |
| Days 3–7 (days-03-07) | 220 | drafted, awaiting founder approval |
| Days 8–14 (days-08-14) | 308 | drafted, awaiting founder approval |
| Days 15–21 (days-15-21) | 308 | drafted, awaiting founder approval |
| Days 22–28 (days-22-28) | 308 | drafted, awaiting founder approval |
| **Drafted so far** | **1,364 of 2,112** | opening 132 + days 1–28 (1,232) |
| Days 29–45 | 748 | not drafted |
