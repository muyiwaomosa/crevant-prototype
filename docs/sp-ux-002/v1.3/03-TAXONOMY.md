# D3 · Complete content taxonomy (tx-0.3) and its migration

Draft for founder approval (decision 7 in the [review pack](README.md)). The machine-readable seed is [taxonomy/content-taxonomy.v0.3.json](taxonomy/content-taxonomy.v0.3.json); the list below is generated from it.

## Summary

| | tx-0.2 (live) | tx-0.3 (draft) |
|---|---|---|
| Categories (interests) | 22 | 22, unchanged |
| Subcategories (topics) | 81 | 244 selectable (81 kept, 166 new, 3 retired) |
| Ids removed | | none |
| Posts, member interests or labels rewritten | | none |

Every category now has real subcategories, including all of the founder's examples word for word: Sports (13, plus Baseball, MMA and the existing Outdoors & adventure), Music (12, plus Latin, Electronic, Singing, Songwriting), Faith (8, plus Church life), Fitness (7, plus Yoga & pilates and the existing Healthy living), Money & business (7, plus the 9 existing finance topics).

## How it works

* **One taxonomy everywhere.** My Interests, the composer, Discover, search, topic pages, recommendations, creator categories, content intelligence and advertiser contexts all read the same active version. No screen keeps its own list.
* **A subcategory implies its category, for free.** A post tagged Football is also in Sports, without using one of its three topic slots. A member who picks Football in My Interests is treated as interested in Sports for discovery, but not the other way round.
* **"All of" a category.** Members can pick a whole category ("All of Sports") instead of subcategories.
* **General catch-alls.** The 14 single, broad topics that tx-0.2 used as placeholders (for example `top.food_cooking`, `top.music`, `top.sports`) stay active and keep every post already tagged with them. In pickers they read "Something else in Music" so creators can still file a post that fits no subcategory.
* **Sensitivity follows the category unless marked.** Health & wellness and Faith stay high; Family and Relationships stay elevated. New exceptions: Gospel (Music) elevated, because it implies faith; Civic life (Community) elevated, because it sits close to political opinion; Pregnancy (Family) high; Migration stories and Overcoming adversity (Stories) elevated. Elevated and high topics are never inferred, never used for ads and never shown in creator-visible audience analytics, as today.
* **Synonyms** on every new topic feed search (searching "soccer" finds Football, "jollof" finds African cuisine).

## Changes to existing topics

| Id | Change | Why |
|---|---|---|
| `top.entrepreneurship` | Label "Starting a business" → "Entrepreneurship" | Founder's wording; old label kept as a synonym |
| `top.investing_basics` | "Investing basics" → "Investing" | Founder's wording |
| `top.personal_finance` | "Personal finance basics" → "Personal finance" | Founder's wording |
| `top.mobility` | "Mobility & strength" → "Mobility" | Founder's wording; Strength Training is now its own topic |
| `top.sales_marketing` | Retired, split into Marketing and Sales | Founder lists them separately |
| `top.photography_crafts` | Retired, split into Photography and Crafts & DIY | Two different audiences |
| `top.spiritual_practices` | Retired, split into Prayer, Bible Study and Reflection & journaling | Founder's Faith list |

**Retired, not merged.** A merge would quietly relabel every old "Sales & marketing" post as only "Marketing". Instead the three combined topics are marked deprecated with a `split_into` list: old posts keep their label and stay findable under each of the new topics, and creators simply can't pick the old one for new posts.

## Migration

| Step | What | Data rewritten |
|---|---|---|
| 1 | Load tx-0.3 as a **draft** with `scripts/taxonomy/load.mjs` (the founder runs the generated SQL, as for tx-0.2). Nothing reads a draft. | None |
| 2 | On approval, the founder activates it. New topics change from `proposed` to `active` in the activation copy (the label check only accepts active topics). | None |
| 3 | Member interests: create the node-level table and copy each `social.member_topics` row to its interest by `legacy_slug` (17 of 22 interests have one). `member_topics` stays and is still written until every reader has moved. | Additive copy only |
| 4 | Legacy `posts.topic`: for new posts, set from the primary topic's interest `legacy_slug`, or left empty for the 5 newer interests, exactly as today. Old posts untouched. | None |
| 5 | Ads contexts (`ads.context_topics`) keep their legacy slugs; no advertiser change in this update. | None |
| 6 | Rollback: re-activate tx-0.2 (still stored). Posts tagged with new tx-0.3 topics keep their ids; they display under their category until tx-0.3 is active again. | None |

Validation done today: the seed loads through the real loader with the unchanged needs matrix re-released as tx-0.3, with no errors (22 interests, 247 topic nodes, 3 deprecated with no merge target, all relations resolved). The tx-0.2 seeds and `scripts/taxonomy-load.test.mjs` are unaffected because the draft lives outside `docs/sp-mvp-ext-001/taxonomy/`; it moves there only on approval.

Also open: `docs/sp-ux-002/CONTENT-TAXONOMY-ALIGNMENT.md` is cited by other documents but was never written. This file replaces it; on approval we'll point those references here.

## The complete list

### Food & cooking

`int.food` · 13 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Food & cooking | `top.food_cooking` | kept, general catch-all ("Something else in Food & cooking") |
| Home cooking & recipes | `top.home_cooking` | new |
| Baking | `top.baking` | new |
| Quick meals | `top.quick_meals` | new |
| World cuisines | `top.world_cuisines` | new |
| African cuisine | `top.african_cuisine` | new |
| Caribbean cuisine | `top.caribbean_cuisine` | new |
| Plant-based | `top.plant_based` | new |
| Restaurants & eating out | `top.restaurants` | new |
| Street food | `top.street_food` | new |
| Drinks | `top.drinks` | new |
| Meal prep | `top.meal_prep` | new |
| Grilling & BBQ | `top.grilling` | new |

### Money & business

`int.money` · 16 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Budgeting (elevated) | `top.budgeting` | kept |
| Paying off debt (high) | `top.debt_repayment` | kept |
| Saving (elevated) | `top.saving` | kept |
| Investing (elevated) | `top.investing_basics` | kept, renamed from "Investing basics" |
| Side income | `top.side_income` | kept |
| Money & family (elevated) | `top.family_finances` | kept |
| Entrepreneurship | `top.entrepreneurship` | kept, renamed from "Starting a business" |
| Sales & marketing | `top.sales_marketing` | retired in tx-0.3, split into `top.marketing`, `top.sales` |
| Running a business | `top.business_operations` | kept |
| Personal finance | `top.personal_finance` | kept, renamed from "Personal finance basics" |
| Financial planning (elevated) | `top.financial_planning` | kept |
| Retirement planning (elevated) | `top.retirement` | kept |
| Marketing | `top.marketing` | new |
| Sales | `top.sales` | new |
| Economics | `top.economics` | new |
| Real estate | `top.real_estate` | new |
| E-commerce | `top.ecommerce` | new |

### Tech

`int.tech` · 8 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Technology | `top.technology` | kept, general catch-all ("Something else in Tech") |
| AI | `top.ai` | new |
| Software & coding | `top.software_coding` | new |
| Gadgets | `top.gadgets` | new |
| Cybersecurity | `top.cybersecurity` | new |
| Data & analytics | `top.data_analytics` | new |
| Apps & tools | `top.apps_tools` | new |
| Digital skills | `top.digital_skills` | new |

### Learning

`int.learning` · 10 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Learning & education | `top.learning_education` | kept, general catch-all ("Something else in Learning") |
| Languages | `top.languages` | new |
| Science | `top.science` | new |
| History | `top.history` | new |
| Maths | `top.maths` | new |
| Study skills | `top.study_skills` | new |
| University life | `top.university_life` | new |
| Online learning | `top.online_learning` | new |
| Homeschooling | `top.homeschooling` | new |
| Philosophy | `top.philosophy` | new |

### Music

`int.music` · 17 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Music | `top.music` | kept, general catch-all ("Something else in Music") |
| Gospel (elevated) | `top.gospel` | new |
| Afrobeats | `top.afrobeats` | new |
| Hip-Hop | `top.hip_hop` | new |
| R&B | `top.rnb` | new |
| Jazz | `top.jazz` | new |
| Classical | `top.classical` | new |
| Pop | `top.pop` | new |
| Rock | `top.rock` | new |
| Country | `top.country` | new |
| Reggae | `top.reggae` | new |
| Music Production | `top.music_production` | new |
| Instruments | `top.instruments` | new |
| Latin | `top.latin_music` | new |
| Electronic | `top.electronic` | new |
| Singing | `top.singing` | new |
| Songwriting | `top.songwriting` | new |

### Film & TV

`int.film` · 9 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Film & TV | `top.film_tv` | kept, general catch-all ("Something else in Film & TV") |
| Movies | `top.movies` | new |
| TV series | `top.tv_series` | new |
| Documentaries | `top.documentaries` | new |
| Animation & anime | `top.animation_anime` | new |
| Nollywood & African cinema | `top.african_cinema` | new |
| Film & TV reviews | `top.film_reviews` | new |
| Filmmaking | `top.filmmaking` | new |
| Reality TV | `top.reality_tv` | new |

### Comedy

`int.comedy` · 6 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Comedy | `top.comedy` | kept, general catch-all ("Something else in Comedy") |
| Stand-up | `top.standup` | new |
| Sketches & skits | `top.skits` | new |
| Memes | `top.memes` | new |
| Satire | `top.satire` | new |
| Everyday humour | `top.everyday_humour` | new |

### Gaming

`int.gaming` · 10 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Gaming | `top.gaming` | kept, general catch-all ("Something else in Gaming") |
| Console gaming | `top.console_gaming` | new |
| PC gaming | `top.pc_gaming` | new |
| Mobile gaming | `top.mobile_gaming` | new |
| Esports | `top.esports` | new |
| Game reviews | `top.game_reviews` | new |
| Retro games | `top.retro_games` | new |
| Game development | `top.game_development` | new |
| Tabletop games | `top.tabletop` | new |
| Game streaming | `top.game_streaming` | new |

### Art & design

`int.art` · 8 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Art & design | `top.art_design` | kept, general catch-all ("Something else in Art & design") |
| Photography & crafts | `top.photography_crafts` | retired in tx-0.3, split into `top.photography`, `top.crafts_diy` |
| Culture & heritage | `top.culture_heritage` | kept |
| Painting & drawing | `top.painting_drawing` | new |
| Digital art | `top.digital_art` | new |
| Graphic design | `top.graphic_design` | new |
| Photography | `top.photography` | new |
| Crafts & DIY | `top.crafts_diy` | new |
| Architecture & interiors | `top.architecture_interiors` | new |

### Fashion & beauty

`int.style` · 13 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Fashion & beauty | `top.style_beauty` | kept, general catch-all ("Something else in Fashion & beauty") |
| Streetwear | `top.streetwear` | new |
| Menswear | `top.menswear` | new |
| Womenswear | `top.womenswear` | new |
| African fashion | `top.african_fashion` | new |
| Modest fashion | `top.modest_fashion` | new |
| Skincare | `top.skincare` | new |
| Makeup | `top.makeup` | new |
| Hair care | `top.hair_care` | new |
| Natural hair | `top.natural_hair` | new |
| Grooming | `top.grooming` | new |
| Sustainable fashion | `top.sustainable_fashion` | new |
| Sneakers | `top.sneakers` | new |

### Books & writing

`int.books` · 10 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Books & writing | `top.books_writing` | kept, general catch-all ("Something else in Books & writing") |
| Fiction | `top.fiction` | new |
| Non-fiction | `top.non_fiction` | new |
| Book reviews | `top.book_reviews` | new |
| Poetry | `top.poetry` | new |
| Creative writing | `top.creative_writing` | new |
| Self-publishing | `top.self_publishing` | new |
| African literature | `top.african_literature` | new |
| Children’s books | `top.childrens_books` | new |
| Reading lists | `top.reading_lists` | new |

### Fitness

`int.fitness` · 10 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Fitness & exercise | `top.fitness_exercise` | kept, general catch-all ("Something else in Fitness") |
| Mobility | `top.mobility` | kept, renamed from "Mobility & strength" |
| Healthy living | `top.healthy_living` | kept |
| Calisthenics | `top.calisthenics` | new |
| Strength Training | `top.strength_training` | new |
| Running | `top.running` | new |
| Cardio | `top.cardio` | new |
| Bodybuilding | `top.bodybuilding` | new |
| Home Workouts | `top.home_workouts` | new |
| Yoga & pilates | `top.yoga_pilates` | new |

### Sports

`int.sports` · 17 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Sports | `top.sports` | kept, general catch-all ("Something else in Sports") |
| Outdoors & adventure | `top.outdoors` | kept |
| Football | `top.football` | new |
| Basketball | `top.basketball` | new |
| Tennis | `top.tennis` | new |
| American Football | `top.american_football` | new |
| Cricket | `top.cricket` | new |
| Hockey | `top.hockey` | new |
| Boxing | `top.boxing` | new |
| Golf | `top.golf` | new |
| Athletics | `top.athletics` | new |
| Swimming | `top.swimming` | new |
| Cycling | `top.cycling` | new |
| Rugby | `top.rugby` | new |
| Motorsports | `top.motorsports` | new |
| Baseball | `top.baseball` | new |
| MMA | `top.mma` | new |

### Health & wellness · high

`int.wellness` · 11 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Sleep (elevated) | `top.sleep` | kept |
| Stress & rest (elevated) | `top.stress_rest` | kept |
| Emotional wellbeing | `top.emotional_wellbeing` | kept |
| Nutrition & meal planning (elevated) | `top.nutrition` | kept |
| Health information (elevated) | `top.health_literacy` | kept |
| Mental health | `top.mental_health` | new |
| Mindfulness | `top.mindfulness` | new |
| Women’s health | `top.womens_health` | new |
| Men’s health | `top.mens_health` | new |
| Healthy ageing | `top.healthy_ageing` | new |
| Living with a long-term condition | `top.chronic_conditions` | new |

### Faith & Spirituality · high

`int.faith` · 10 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Faith & spirituality | `top.faith_spirituality` | kept, general catch-all ("Something else in Faith & Spirituality") |
| Prayer, study & reflection | `top.spiritual_practices` | retired in tx-0.3, split into `top.prayer`, `top.bible_study`, `top.reflection_journaling` |
| Christianity | `top.christianity` | new |
| Bible Study | `top.bible_study` | new |
| Prayer | `top.prayer` | new |
| Theology | `top.theology` | new |
| Worship | `top.worship` | new |
| Discipleship | `top.discipleship` | new |
| Testimonies | `top.testimonies` | new |
| Other Faiths | `top.other_faiths` | new |
| Church life | `top.church_life` | new |

### Travel

`int.travel` · 12 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Travel | `top.travel` | kept, general catch-all ("Something else in Travel") |
| Travel tips | `top.travel_tips` | new |
| Budget travel | `top.budget_travel` | new |
| Luxury travel | `top.luxury_travel` | new |
| Solo travel | `top.solo_travel` | new |
| Family travel | `top.family_travel` | new |
| Road trips | `top.road_trips` | new |
| Africa | `top.travel_africa` | new |
| Europe | `top.travel_europe` | new |
| The Americas | `top.travel_americas` | new |
| Asia & Pacific | `top.travel_asia_pacific` | new |
| Middle East | `top.travel_middle_east` | new |

### Family & parenting · elevated

`int.family` · 13 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Parenting | `top.parenting` | kept |
| Child development | `top.child_development` | kept |
| Family life | `top.family_life` | kept |
| Home & everyday living | `top.home_living` | kept |
| Babies & early years | `top.early_years` | kept |
| Parenting teens | `top.parenting_teens` | kept |
| Blended & step families | `top.blended_families` | kept |
| Caregiving | `top.caregiving` | kept |
| Pregnancy (high) | `top.pregnancy` | new |
| Adoption & fostering | `top.adoption_fostering` | new |
| Grandparenting | `top.grandparenting` | new |
| School life | `top.school_life` | new |
| Family activities | `top.family_activities` | new |

### Relationships & dating · elevated

`int.relationships` · 10 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Marriage & partnership | `top.marriage` | kept |
| Dating | `top.dating` | kept |
| Friendship | `top.friendship` | kept |
| Communication | `top.communication` | kept |
| Working through conflict | `top.conflict_resolution` | kept |
| Healthy boundaries | `top.boundaries` | kept |
| Trust & intimacy (high) | `top.intimacy` | kept |
| Single life | `top.singleness` | kept |
| Weddings | `top.weddings` | new |
| Long-distance relationships | `top.long_distance` | new |

### Career & work

`int.career` · 12 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Career growth | `top.career_growth` | kept |
| Leadership | `top.leadership` | kept |
| Job search & interviews | `top.job_search` | kept |
| Negotiation | `top.negotiation` | kept |
| Working with others | `top.workplace_relationships` | kept |
| Public speaking | `top.public_speaking` | kept |
| Career change | `top.career_change` | kept |
| Project management | `top.project_management` | kept |
| Remote work | `top.remote_work` | new |
| Freelancing | `top.freelancing` | new |
| Early career | `top.early_career` | new |
| Professional development | `top.professional_development` | new |

### Personal growth

`int.growth` · 13 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Habits & productivity | `top.habits_productivity` | kept |
| Confidence | `top.confidence` | kept |
| Reflection & journaling | `top.reflection_journaling` | kept |
| Purpose & values | `top.purpose_values` | kept |
| Critical thinking & problem-solving | `top.critical_thinking` | kept |
| Decision-making | `top.decision_making` | kept |
| Mindset & resilience | `top.mindset_resilience` | kept |
| Character & integrity | `top.character` | kept |
| Wisdom & life lessons | `top.wisdom` | kept |
| Gifts & strengths | `top.gifts_strengths` | kept |
| Identity & self-understanding (elevated) | `top.identity` | kept |
| Goal setting | `top.goal_setting` | new |
| Emotional intelligence | `top.emotional_intelligence` | new |

### Community & giving back

`int.community` · 9 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Volunteering & service | `top.volunteering` | kept |
| Mentoring | `top.mentoring` | kept |
| Local community | `top.local_community` | kept |
| Community leadership & organising | `top.community_organising` | kept |
| Social impact & causes (elevated) | `top.social_impact` | kept |
| Cultural communities (elevated) | `top.cultural_communities` | kept |
| Fundraising | `top.fundraising` | new |
| Environment | `top.environment` | new |
| Civic life (elevated) | `top.civic_life` | new |

### Life moments & stories

`int.stories` · 7 subcategories

| Subcategory | Id | Status |
|---|---|---|
| Celebrations | `top.celebrations` | kept |
| Personal stories | `top.personal_stories` | kept |
| Grief & loss (high) | `top.grief_loss` | kept |
| Milestones | `top.milestones` | new |
| Migration stories (elevated) | `top.migration_stories` | new |
| Overcoming adversity (elevated) | `top.overcoming_adversity` | new |
| Gratitude | `top.gratitude` | new |

