# UX-004-05: one sponsored post, several commercial categories

Status: built, held from member Production (`supabase/members-held-migrations.txt`).
Migration: `supabase/migrations/20261226000000_ads_multi_category.sql`.

## Assessment

The managed advertising engine (20261208000000 and later) already stored a
campaign's categories as a list (`ads.campaigns.categories text[]`), and
matching (`ads.choose`) already treated that list as "any of". The Control
Center form already used checkboxes. So this is an extension of the existing
engine, not a new one. No join table and no data migration were needed:
every existing campaign keeps its categories as they were.

Before this change, four things were missing:

- Sensitive categories were kept out only because nobody had added one to the
  reviewed list. Nothing stopped someone from adding one.
- A campaign could list the same category twice.
- A served ad didn't record which category it matched, so reports couldn't
  show delivery by category without risking counting an ad twice.
- The form didn't say that a member matches any of the chosen categories and
  counts once.

## Design

- **Approved categories.** A category is approved when it is on the reviewed
  list (`ads.categories`). Only a reviewed migration can add one.
- **Sensitive categories are refused.** `ads.category_is_sensitive` covers
  health, religion, politics, sexuality and dating, ethnicity, finance
  hardship, alcohol, gambling, weapons, private engagement activity and similar
  attributes. Three checks use it:
  - The constraint `categories_not_sensitive` keeps these categories off the
    reviewed list.
  - The targeting trigger refuses them on a campaign or an advertiser with the
    error `sensitive_ad_category`.
  - A member can't choose one, because it is not on the list.
- **Each category once.** The targeting trigger keeps each category once, in
  the order chosen.
- **Matching is unchanged.** A member is matched in this order:
  1. a declared preference in any of the campaign's categories;
  2. otherwise, the post's non-sensitive topic;
  3. otherwise, a non-personalized ad, if the campaign allows it.

  Exclusions work as before. Excluding any one of a campaign's categories, or
  hiding the ad or the advertiser, removes the whole campaign for that member.
- **Attribution.** Each preference-matched serve records exactly one
  category in `ads.impressions.matched_category`. It is the member's chosen
  category that comes first in list order, the same one "Why this ad" names.
  Like every other observation, it is recorded once and never rewritten.
  Earlier serves were backfilled from their recorded label.
- **Reports.** The campaign report adds `categories` and `by_category`
  (impressions and clicks per category). The advertiser's own report withholds
  every category figure under 10.
- **Control Center.** The form shows "Commercial categories (choose one or
  more)" as a fieldset of checkboxes. The fieldset carries an
  `aria-describedby` explanation and a polite live "N chosen." count. Each
  option is at least 44px high, with checked and focus states. The campaign
  card lists its categories, and the report shows a "Chose X" row for each
  category.

## Dedup and attribution

| What | How it's counted | Effect |
|---|---|---|
| Served ad | One row per serve, one campaign per serve | A member is one recipient however many categories they match |
| Caps | Per member and per campaign, never per category | 6 a day per member, a campaign at most 3 a day, one ad every 20 seconds per slot |
| View, click | Once per served ad | A click counts only after a valid view |
| Eligible audience, reach | `count(distinct member)` | Each member once |
| By category | Each preference serve belongs to one category | The rows add up exactly to the preference delivery |
| Verified conversions, simulated revenue | Per campaign and month | Unchanged; never multiplied by categories |

## Tests

- `supabase/tests/041_ads_multi_category.sql`: read-only checks, also run on
  member Production through `members-checks.txt`.
- `supabase/tests-local/360_ads_multi_category.sql` covers:
  - sensitive categories refused on the list, campaigns, advertisers and
    preferences;
  - categories kept once, in order;
  - any-of matching;
  - one-category attribution;
  - the campaign cap for a member who matches two categories;
  - hiding the advertiser and removing preferences;
  - report counts: 20 served, 17 impressions, reach 15, audience counted once
    against 28 preference rows, the by-category split adding up, and 4
    conversions;
  - figures under 10 withheld in the advertiser's own report;
  - the matched category can't be rewritten.
- The staging rollback `scripts/db/staging-rollback-ads-multi-category.sql` is
  tested by `scripts/db/rollback-ads-multi-category-test.sh`.
- The vitest form and report test is in `src/app/app.test.tsx`.
- The advertising e2e journey now picks two categories.

## Screenshots

`docs/design/ux-004/sponsored/campaign-form-desktop-1440.png` and
`campaign-form-mobile-390.png` (deviceScaleFactor 2). Both show the real
`AdsManagePage` with fixture data.

## Founder decisions needed

1. **Category exclusion.** Excluding one of a campaign's categories currently
   removes the whole campaign for that member. This is the more protective
   choice, and today's behaviour. Keep it, or only skip that category?
2. **Retiring a category.** There is no way yet to retire a category short of
   a migration, which also means there is no approval flag. Is one wanted?
3. **Campaign categories vs advertiser onboarding.** A campaign's categories
   are not limited to the advertiser's onboarding categories. Should they be?
4. **Release.** When should this migration be released to member Production?
