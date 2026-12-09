# D3 · Complete content taxonomy (tx-0.3) for review

**Status: approved and baselined, December 9, 2026** (founder's formal planning approval, [register](00-DECISION-REGISTER.md)). This is the tx-0.3 baseline. Existing posts, classifications, member interests and history are preserved. Further expansion is to be informed by actual member behaviour and goes through change control. Nothing here is loaded or active. The machine-readable seed, with every id, synonym and sensitivity, is [taxonomy/content-taxonomy.v0.3.json](taxonomy/content-taxonomy.v0.3.json); the list below is generated from it, so the two cannot disagree.

## At a glance

| | Count | What it means |
|---|---|---|
| Categories | 22 | Unchanged from tx-0.2, the version live today |
| Existing subcategories, unchanged | 74 | Same id, same name |
| Renamed | 4 | Same id, new name, old name kept as a search synonym |
| New | 176 | Added in tx-0.3 (166 in the first draft, plus 10 from your December 9 review) |
| Deprecated | 3 | Kept for old posts, no longer offered for new ones |
| **Subcategories you can choose** | **254** | 74 + 4 + 176 |

No post, label or member interest is rewritten by any of this.

## Your December 9 review of proposed additions

You accepted the 22 categories, the kept ids and the three deprecations in principle, and asked us to check 20 proposed additions against existing topics and synonyms. Where an existing topic already covers the subject, we added the word as a search synonym instead of a new topic, so searching for it still finds the right posts.

| Category | Proposed | Result | Reason |
|---|---|---|---|
| Personal growth | Discipline | **Covered** by Habits & productivity | "discipline" is already its synonym; "self-discipline" added |
| Personal growth | Motivation | **Covered** by Mindset & resilience | Same posts; "motivation", "motivational", "inspiration" added as synonyms |
| Personal growth | Time management | **Covered** by Habits & productivity | "time management" added as a synonym |
| Money & business | Business strategy | **Added** | Not covered: Running a business is day-to-day operations, Entrepreneurship is starting out |
| Money & business | Content creation | **Added** | Nothing covered it, and it matters on a creator platform |
| Money & business | Business operations | **Covered**: it is the existing topic Running a business (id `top.business_operations`) | Would be an exact duplicate; synonym added |
| Tech | Robotics | **Added** | Not covered by AI or Gadgets |
| Tech | Innovation | **Covered** by Something else in Tech and Entrepreneurship | Too broad to be its own topic; synonym added to both |
| Sports | Volleyball | **Added** | Not covered |
| Sports | Table tennis | **Added** | Not covered ("ping pong" as synonym) |
| Learning | Teaching | **Added** | Not covered: Homeschooling is for parents |
| Learning | Research | **Covered** by Science and University life | Synonyms added ("research", "academic research", "phd") |
| Books & writing | Biographies | **Covered** by Non-fiction | "biography" was already a synonym; "biographies", "autobiography" added |
| Health & wellness | Recovery | **Added**, **high** sensitivity | Not covered. Covers addiction, illness, injury and surgery; never inferred or used for ads |
| Health & wellness | Preventive health | **Added**, elevated, like Health information | Check-ups and screening are distinct from general health news |
| Travel | Adventure travel | **Added** | Outdoors & adventure (Sports) is local recreation like hiking; trips like treks and safaris belong in Travel |
| Travel | Culture & experiences | **Covered** by Culture & heritage (Art & design) plus the region topics | Would duplicate Culture & heritage; travel synonyms added to it |
| Art & design | Illustration | **Covered** by Painting & drawing and Digital art | "illustration" was already a synonym of both |
| Art & design | Sculpture | **Added** | Not covered (ceramics and pottery as synonyms) |
| Career & work | Workplace productivity | **Covered** by Habits & productivity and Project management | Synonyms added to both |

**Result: 10 added, 10 covered by existing topics.** No new categories.

**Renamed: Football is now "Football (Soccer)"**, with "football" and "soccer" kept as synonyms. American Football stays as it is, so the two can't be confused. Football is new in tx-0.3, so no existing post is affected.

## How to read the list

* Each category lists its subcategories in four groups: **Existing, unchanged**, **Renamed**, **New** and **Deprecated**. A group is left out where it is empty.
* **"Something else in X"** is the broad topic tx-0.2 already had for that category (for example Music). It keeps every post already tagged with it, and lets a creator file a post that fits no subcategory.
* A subcategory always brings its category with it for free. A post tagged Football is also in Sports, without using one of its three topic slots (decision 5).
* Members can also choose a whole category ("All of Sports") in My Interests.
* **Sensitivity.** Most topics are standard. Where a topic differs from its category it is marked in brackets, for example "Gospel [elevated]". Elevated and high topics are never inferred about a member, never used for advertising and never shown in creator audience analytics. Health & wellness and Faith & Spirituality are high as whole categories; Family & parenting and Relationships & dating are elevated.

## The three deprecations, explained

Each of these was one topic in tx-0.2 that combined two or three different things. Your lists name them separately, so tx-0.3 splits them.

| Old topic | Becomes | Why it was split |
|---|---|---|
| Sales & marketing (Money & business) | Marketing, Sales | You list them separately, and they attract different creators and members. |
| Photography & crafts (Art & design) | Photography, Crafts & DIY | Two different audiences who rarely want each other's posts. |
| Prayer, study & reflection (Faith & Spirituality) | Prayer, Bible Study, Reflection & journaling | Your Faith list names Prayer and Bible Study; reflection already exists as its own topic. |

**Why deprecate rather than merge.** A merge would quietly relabel every existing "Sales & marketing" post as only "Marketing", which would be wrong for half of them. Deprecating means:

* old posts keep the label they were given and are findable under each of the new topics;
* creators simply can't pick the old topic for new posts;
* nothing is deleted, so it can be reversed.

## The complete list

### Food & cooking

13 subcategories you can choose.

* **Existing, unchanged:** Something else in Food & cooking (catch-all, id kept from tx-0.2)
* **New:** Home cooking & recipes, Baking, Quick meals, World cuisines, African cuisine, Caribbean cuisine, Plant-based, Restaurants & eating out, Street food, Drinks, Meal prep, Grilling & BBQ

### Money & business

18 subcategories you can choose.

* **Existing, unchanged:** Budgeting [elevated], Paying off debt [high], Saving [elevated], Side income, Money & family [elevated], Running a business, Financial planning [elevated], Retirement planning [elevated]
* **Renamed:** Investing (was "Investing basics"), Entrepreneurship (was "Starting a business"), Personal finance (was "Personal finance basics")
* **New:** Marketing, Sales, Economics, Real estate, E-commerce, **Business strategy** (added in your Dec 9 review), **Content creation** (added in your Dec 9 review)
* **Deprecated:** Sales & marketing (split into Marketing and Sales)

### Tech

9 subcategories you can choose.

* **Existing, unchanged:** Something else in Tech (catch-all, id kept from tx-0.2)
* **New:** AI, Software & coding, Gadgets, Cybersecurity, Data & analytics, Apps & tools, Digital skills, **Robotics** (added in your Dec 9 review)

### Learning

11 subcategories you can choose.

* **Existing, unchanged:** Something else in Learning (catch-all, id kept from tx-0.2)
* **New:** Languages, Science, History, Maths, Study skills, University life, Online learning, Homeschooling, Philosophy, **Teaching** (added in your Dec 9 review)

### Music

17 subcategories you can choose.

* **Existing, unchanged:** Something else in Music (catch-all, id kept from tx-0.2)
* **New:** Gospel [elevated], Afrobeats, Hip-Hop, R&B, Jazz, Classical, Pop, Rock, Country, Reggae, Music Production, Instruments, Latin, Electronic, Singing, Songwriting

### Film & TV

9 subcategories you can choose.

* **Existing, unchanged:** Something else in Film & TV (catch-all, id kept from tx-0.2)
* **New:** Movies, TV series, Documentaries, Animation & anime, Nollywood & African cinema, Film & TV reviews, Filmmaking, Reality TV

### Comedy

6 subcategories you can choose.

* **Existing, unchanged:** Something else in Comedy (catch-all, id kept from tx-0.2)
* **New:** Stand-up, Sketches & skits, Memes, Satire, Everyday humour

### Gaming

10 subcategories you can choose.

* **Existing, unchanged:** Something else in Gaming (catch-all, id kept from tx-0.2)
* **New:** Console gaming, PC gaming, Mobile gaming, Esports, Game reviews, Retro games, Game development, Tabletop games, Game streaming

### Art & design

9 subcategories you can choose.

* **Existing, unchanged:** Something else in Art & design (catch-all, id kept from tx-0.2), Culture & heritage
* **New:** Painting & drawing, Digital art, Graphic design, Photography, Crafts & DIY, Architecture & interiors, **Sculpture** (added in your Dec 9 review)
* **Deprecated:** Photography & crafts (split into Photography and Crafts & DIY)

### Fashion & beauty

13 subcategories you can choose.

* **Existing, unchanged:** Something else in Fashion & beauty (catch-all, id kept from tx-0.2)
* **New:** Streetwear, Menswear, Womenswear, African fashion, Modest fashion, Skincare, Makeup, Hair care, Natural hair, Grooming, Sustainable fashion, Sneakers

### Books & writing

10 subcategories you can choose.

* **Existing, unchanged:** Something else in Books & writing (catch-all, id kept from tx-0.2)
* **New:** Fiction, Non-fiction, Book reviews, Poetry, Creative writing, Self-publishing, African literature, Children’s books, Reading lists

### Fitness

10 subcategories you can choose.

* **Existing, unchanged:** Something else in Fitness (catch-all, id kept from tx-0.2), Healthy living
* **Renamed:** Mobility (was "Mobility & strength")
* **New:** Calisthenics, Strength Training, Running, Cardio, Bodybuilding, Home Workouts, Yoga & pilates

### Sports

19 subcategories you can choose.

* **Existing, unchanged:** Something else in Sports (catch-all, id kept from tx-0.2), Outdoors & adventure
* **New:** Football (Soccer), Basketball, Tennis, American Football, Cricket, Hockey, Boxing, Golf, Athletics, Swimming, Cycling, Rugby, Motorsports, Baseball, MMA, **Volleyball** (added in your Dec 9 review), **Table tennis** (added in your Dec 9 review)

### Health & wellness

13 subcategories you can choose. Whole category is **high** sensitivity.

* **Existing, unchanged:** Sleep [elevated], Stress & rest [elevated], Emotional wellbeing, Nutrition & meal planning [elevated], Health information [elevated]
* **New:** Mental health, Mindfulness, Women’s health, Men’s health, Healthy ageing, Living with a long-term condition, **Recovery** (added in your Dec 9 review), **Preventive health [elevated]** (added in your Dec 9 review)

### Faith & Spirituality

10 subcategories you can choose. Whole category is **high** sensitivity.

* **Existing, unchanged:** Something else in Faith & Spirituality (catch-all, id kept from tx-0.2)
* **New:** Christianity, Bible Study, Prayer, Theology, Worship, Discipleship, Testimonies, Other Faiths, Church life
* **Deprecated:** Prayer, study & reflection (split into Prayer and Bible Study and Reflection & journaling)

### Travel

13 subcategories you can choose.

* **Existing, unchanged:** Something else in Travel (catch-all, id kept from tx-0.2)
* **New:** Travel tips, Budget travel, Luxury travel, Solo travel, Family travel, Road trips, Africa, Europe, The Americas, Asia & Pacific, Middle East, **Adventure travel** (added in your Dec 9 review)

### Family & parenting

13 subcategories you can choose. Whole category is **elevated** sensitivity.

* **Existing, unchanged:** Parenting, Child development, Family life, Home & everyday living [standard], Babies & early years, Parenting teens, Blended & step families, Caregiving
* **New:** Pregnancy [high], Adoption & fostering, Grandparenting, School life, Family activities

### Relationships & dating

10 subcategories you can choose. Whole category is **elevated** sensitivity.

* **Existing, unchanged:** Marriage & partnership, Dating, Friendship [standard], Communication [standard], Working through conflict, Healthy boundaries, Trust & intimacy [high], Single life
* **New:** Weddings, Long-distance relationships

### Career & work

12 subcategories you can choose.

* **Existing, unchanged:** Career growth, Leadership, Job search & interviews, Negotiation, Working with others, Public speaking, Career change, Project management
* **New:** Remote work, Freelancing, Early career, Professional development

### Personal growth

13 subcategories you can choose.

* **Existing, unchanged:** Habits & productivity, Confidence, Reflection & journaling, Purpose & values, Critical thinking & problem-solving, Decision-making, Mindset & resilience, Character & integrity, Wisdom & life lessons, Gifts & strengths, Identity & self-understanding [elevated]
* **New:** Goal setting, Emotional intelligence

### Community & giving back

9 subcategories you can choose.

* **Existing, unchanged:** Volunteering & service, Mentoring, Local community, Community leadership & organising, Social impact & causes [elevated], Cultural communities [elevated]
* **New:** Fundraising, Environment, Civic life [elevated]

### Life moments & stories

7 subcategories you can choose.

* **Existing, unchanged:** Celebrations, Personal stories, Grief & loss [high]
* **New:** Milestones, Migration stories [elevated], Overcoming adversity [elevated], Gratitude

## What approval covers, and what it does not

Approving decision 7 approves the names, the grouping, the sensitivities and the three deprecations above. The loader check we ran (`scripts/taxonomy/load.mjs`, exit 0: 22 categories, 257 topic records, every relation resolved) shows only that the file is **structurally valid**. It is not evidence that the names or groupings are right; that is your call.

## Migration

| Step | What | Data rewritten |
|---|---|---|
| 1 | Load tx-0.3 as a **draft** with `scripts/taxonomy/load.mjs` (the founder runs the generated SQL, as for tx-0.2). Nothing reads a draft. | None |
| 2 | On approval, the founder activates it. New topics change from `proposed` to `active` in the activation copy (the label check only accepts active topics). | None |
| 3 | Member interests: create the node-level table and copy each `social.member_topics` row to its interest by `legacy_slug` (17 of 22 interests have one). `member_topics` stays and is still written until every reader has moved. | Additive copy only |
| 4 | Legacy `posts.topic`: for new posts, set from the primary topic's interest `legacy_slug`, or left empty for the 5 newer interests, exactly as today. Old posts untouched. | None |
| 5 | Ads contexts (`ads.context_topics`) keep their legacy slugs; no advertiser change in this update. | None |
| 6 | Rollback: re-activate tx-0.2 (still stored). Posts tagged with new tx-0.3 topics keep their ids; they display under their category until tx-0.3 is active again. | None |

Structural check: the seed loads through the real loader with the unchanged needs matrix re-released as tx-0.3, with no errors (22 interests, 247 topic nodes, 3 deprecated with no merge target, all relations resolved). The tx-0.2 seeds and `scripts/taxonomy-load.test.mjs` are unaffected because the draft lives outside `docs/sp-mvp-ext-001/taxonomy/`; it moves there only on approval.

Also open: `docs/sp-ux-002/CONTENT-TAXONOMY-ALIGNMENT.md` is cited by other documents but was never written. This file replaces it; on approval we'll point those references here.
