# SP-UX-001 R2: Copy and terminology register

Branch `claude/sp-ux-001-r2-copy`, from `claude/sp-ux-001-baseline` at
5053a0a (what staging runs). **Docs only: no app code changes here.** Every
proposal below is for a later implementation package.

**The standard (founder brief).** Every screen does three things:
1. **Show** what matters (a number, a state, a post).
2. **Tell** what it means, in one line.
3. **Point** to what to do next (one action).

Short, plain, one vocabulary everywhere. Explanations move to Help, an
expandable, or the tour. Proposed copy avoids dashes where practical.

**Sources checked.** Every user-facing string in `src/app` (components,
sheets, empty states, errors, toasts, visible `aria-label`s, tooltips,
onboarding, the tour, Help) and the non-landing screens of `src/public`
(sign in, register, confirm, set and reset password, account, policy
acceptance, public post page). Founder, moderator and tester screens
(Control Center, Moderation, ad management, video device test, the founder
review of referrals) are operator tools and out of scope; they are listed in
section 7 only where a member-facing term leaks into them.

**Rules of this register.**
* **Rewards Rules 1.1** (`docs/policies/interim-1.0/REWARDS-RULES.md`) is the
  source of truth for every number and condition. Levels: Member 0,
  Connector 100, Contributor 500, Influencer 2,500, Ambassador 10,000,
  Champion 25,000. Qualification: 2,500 points not counting points on hold,
  in good standing, plus a review. Clique ×5 after 24 hours. Like earns
  nothing. Every figure in proposed copy is read from the server
  (`app_points_schedule`, `app_connection_progress`); the numbers shown here
  are today's values.
* **Flags.** `LEGAL` (age, policy acceptance, account deletion and similar),
  `REWARD` (a material reward condition: limits, review, holds, reversals,
  no cash value, simulated), `PRIVACY` (who sees what). A flagged row whose
  proposed text is **shorter** carries **SIGN-OFF**: it needs founder and
  counsel approval before it ships. Nothing flagged is removed; at most it
  moves one tap away (Help or an expandable), and that move is also marked
  SIGN-OFF.
* **Not changed, approved copy.** The public website brand messaging in
  `src/public/landing`, the founder-approved introduction and pilot
  disclosures in `src/public/JoinPage.tsx:66, 100`, the five welcome cards
  (`src/app/welcome.tsx:24-48`, the founder's words, verbatim), and the
  policy documents themselves. See section 6.

---

## 1. Splitpost vocabulary

One term per idea, used the same way on Home, Discover, Profile, My Split,
Insights, Settings, onboarding and Help.

### 1.1 Points, score and rewards

| Canonical term | Plain meaning (one line) | Retire |
|---|---|---|
| **Connection Points** (points) | What you earn for each eligible action, such as a save or a repost. | "recognized points", "redeemable points", "reward-eligible points" (pre-1.1 terms), "Contribution" as a label |
| **Connection Score** (score) | All the points you've kept, added up. It never resets. | "Lifetime" in the label, "Score (lifetime)", "lifetime total", "Connection Score · lifetime" |
| **Points today / this month** | Points earned in that period. Not your score. | "+N today" without "points" in visible text where space allows |
| **Level** | A named stage your score reaches: Member, Connector, Contributor, Influencer, Ambassador, Champion. Recognition only. | "Connection Journey", "milestone" for levels |
| **Qualify / Qualified** | Reaching 2,500 points (not counting points on hold) and passing a review. It unlocks your simulated rewards. | "goals" for supporters, "supporter goals", "eligibility review" (say "review"), "as a supporter" on the score chip |
| **Review** | Splitpost checks your account or an award before it counts. | "integrity review" in member UI (keep in the Rules), "quick review" |
| **On hold** | Points paused while Splitpost reviews them. They stay in your score but don't count toward qualifying or rewards yet. | "held", "pending review" for held points |
| **Waiting for review** | A referral award not yet approved. | "pending review", "Pending qualification" (member UI) |
| **Reversed** | Points taken back, for example when content is removed. Shown as a new entry. | "reversal" as a label |
| **Daily limit** | The most points you can earn in a day: 200 in all, 100 from one creator. You can keep going; it just doesn't earn. | "Rewarded up to N times a day" (say "Up to N a day") |
| **Simulated rewards** | Your share of the monthly rewards pool, calculated but never paid. | "earnings" for supporters, "your split" as a money term, "fan rewards", "supporter earnings" |
| **Creator share** | Your simulated share of ads shown with your own posts. | "creator earnings" (except where the Rules name the qualification), "Monetization" |
| **Simulated** | Calculated for practice. No money is paid. Every money figure carries it. | "practice amounts", "estimated value" without Simulated |
| **Locked / Unlocked** | Labels on simulated rewards before and after you qualify. Nothing is paid either way. | "accumulated", "release" in member UI |
| **Settled** | Closed in a monthly statement. | "allocated" in member UI |
| **Rewards pool** | The monthly simulated amount shared across everyone's unsettled points. | "fan rewards pool" in member UI (see open question Q3) |

### 1.2 Actions

| Canonical term | Plain meaning | Retire |
|---|---|---|
| **Like** | Shows you liked a post. Earns nothing. | "Unlike, 3 likes" stays for screen readers only |
| **Save** / **Saved** | Keeps a post in your Saved list. Earns points. | "bookmark" in copy |
| **Comment** | A reply on a post. A **meaningful comment** earns points. | "Thoughtful comment" (Rules say "meaningful") |
| **Repost** / **Reposted** / **Undo repost** | Puts a post in your followers' Home inside Splitpost, credited to its creator. Earns points once per post. | "Share with my followers", "Shared" (for reposts), "Undo share", "[Name] shared", "Shares with followers" |
| **Share** | Sends a link outside Splitpost, or copies it. Earns only when someone opens it and engages. | "Share outside Splitpost" as the button label (keep it as the sheet line), "Link shared" |
| **Copy link** | Copies the post's link. Same rule as Share. | |
| **Watch through** | Watching at least 90% of a video. Earns points. | "Watched a video through", "Video completion", "Watch" |
| **Contribution** | An action that can earn points: save, meaningful comment, watch through, repost, a share someone engages with, a qualified referral. | "support" as a synonym for earning actions |
| **Engagement** | Any interaction with a post, likes included. Not all of it earns. | Using "engagement" to mean points |

### 1.3 People and places

| Canonical term | Plain meaning | Retire |
|---|---|---|
| **Home** | Posts from people you follow, newest first. | "feed", "your feed", "Following feed", "Home feed" in visible copy |
| **Discover** | New people and posts outside who you follow. | |
| **Follow / Following** | See someone's posts on Home. | |
| **Clique** / **Add to Clique** / **In your Clique** | The creators you keep closest. Their posts come first and your points there count 5×, after 24 hours. | "Join Clique", "Join their Clique", "joins your Clique", "Choose your Clique" (as a button), "My Clique" vs "Your Clique" mix (use "Your Clique"; keep "My Clique" only as the Home filter name if it stays) |
| **Creator** | Anyone who posts. | |
| **Supporter** | Anyone who engages with creators. Every member is both. | "fan", "consumer" in member UI |
| **Active supporters** | Followers who took part in your posts in the last 28 days. | "Active Supporters" (capitals), "returning active supporters" in member UI except the creator goals |
| **Member** | Anyone with a Splitpost account. Also the first level's name. | "participant", "user" |
| **My Split** | Your points, qualifying, simulated rewards and how to earn more. | "Your split" as a money definition |
| **Insights** | How your posts are doing. Only you see it. | "Your Insights" as a title (say "Insights") |
| **Settings** | Account, privacy, sharing and ads, Clique, saved posts, notices. | "Only you see this" as a section title |
| **Help** | Getting started, the tour, and how Splitpost works. | "Help & getting started" as a long title (keep as the page title; entry label "Help") |
| **Early access** / **pilot** | See open question Q2. | Mixing both on one screen |

### 1.4 Insights measures

| Canonical term | Plain meaning | Retire |
|---|---|---|
| **Viewers** (unique viewers) | Different people who saw a post. Each person counts once. | "Reached", "Saw a post", "Unique viewers" as a tile label (keep "unique" in the definition) |
| **Views** | Every time a post is seen, repeats included. **Not measured yet** (January 8, B8). | "Views count opened posts" (contradicts the viewer rule) |
| **Reach** | How many different people saw any of your posts. | "Available", "coverage", "Reached:" |
| **Engaged** | Viewers who commented, saved, reposted, shared or watched a video through. | "Engaged viewers commented, saved, shared…" (add repost) |
| **Viewed only** | Viewers who didn't engage. | "Viewed without interacting", "passive viewers" |
| **Engagement rate** | Engaged ÷ viewers. | |
| **Attention** | What viewers did once they saw it: engaged or viewed only, videos watched through. Reading time isn't measured. | "Connections" as an attention measure |
| **Connections** | Founder health metric only. | "Connections this week" in member Insights (say "Followers who engaged") |
| **Support intent** | A non-binding "I'd support you" from a member. Nothing is charged. | |

---

## 2. Before and after register

Columns: **Where** (file:line), **Now**, **Proposed**, **Why**, **Cat**
(T terminology, R reduction, P progressive disclosure, N new feature copy),
**Flag**.

### 2.1 Home: score chip and score sheet

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| H1 | `connection.tsx:191` | "Connection Score" | "Connection Score" (unchanged, no "Lifetime") | Already right; keep as the one primary label | T | |
| H2 | `connection.tsx:150-151` | "49% of 2,500 to qualify as a supporter" | "1,225 of 2,500 to qualify" | Points, not a percentage; "as a supporter" is jargon on Home | T, R | REWARD |
| H3 | `connection.tsx:156` | "75 to Connector" | "75 points to Connector" | Says what the number is | T | |
| H4 | `connection.tsx:224-225` | "+18 today" | "+18 points today" (or keep "+18 today" with the sr text if it doesn't fit at 320px) | Score vs points distinction | T | |
| H5 | `connection.tsx:243` | Sheet lede: "Your score is every Connection Point you've earned, for life, after any reversals. Points today and this month are what you earned in those periods." | "Your score is every point you've kept. It never resets." | One line; the today/month labels speak for themselves | R, T | REWARD, SIGN-OFF ("after any reversals" moves to Help: "How your score works") |
| H6 | `connection.tsx:247` | "Score (lifetime)" | "Score" | Brief: no "Lifetime" in the primary label | T | |
| H7 | `connection.tsx:248` | "Points today, of 200" | "Points today · limit 200" | Shows the limit as a limit | T | REWARD |
| H8 | `connection.tsx:250` | "Level 2 of 6" / "Connector" | "Level · Connector" (stat), "Level 2 of 6" as the small line | Level is a name first | T | |
| H9 | `connection.tsx:254` | "1,275 points to 2,500, when Splitpost reviews your account to unlock your settled rewards" | "1,275 points to qualify. Then we review your account." | Plain; keeps the review condition | R | REWARD, SIGN-OFF |
| H10 | `connection.tsx:134-135` | "3 points are on hold for review. They don't count toward the 2,500 until the review clears them." | "3 points on hold for review. They don't count toward qualifying yet." | Shorter, same condition | R | REWARD, SIGN-OFF |
| H11 | `connection.tsx:260`, `connection.tsx:89` | "You've reached today's points limit. You can keep engaging; points start again tomorrow." | "Daily limit reached. Keep going: points restart tomorrow." | Shorter, same meaning | R | REWARD, SIGN-OFF |
| H12 | `connection.tsx:265-266` | "Clique ×5: earn 5× Connection Points when you engage with a creator who has been in your Clique for 24 hours." | Move to "Boost your score" (N4). Sheet keeps: "Clique ×5 after 24 hours." | Detail belongs in Boost | P, R | REWARD, SIGN-OFF |
| H13 | `connection.tsx:271` | "At most 200 Connection Points a day in all." | Merged into H7 | Said twice | R | REWARD |
| H14 | `connection.tsx:274` | "Levels are recognition only. Connection Points are not money and have no cash value." | "Points have no cash value. Levels are recognition only." | Keep both facts, lead with the material one | R | REWARD |
| H15 | `connection.tsx:276` | "Open My Split" | Two buttons: "Boost your score" (primary), "Open My Split" | Next action first (N4) | N | |
| H16 | `connection.tsx:94-99` | Toasts: "+3 Connection Points on hold for review" / "They count if the review clears them." / "pending review" / "They count once the review is done." | "+3 points on hold" / "They count after a review." and "+20 points waiting for review" / "They count once approved." | Two states, two clear names (on hold vs waiting for review) | T, R | REWARD |
| H17 | `connection.tsx:99` | "Thanks for supporting someone in your Clique!" | "Clique ×5" | Shows the reason, not a thank-you | R | |

### 2.2 Home: feed, header, onboarding, empty states

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| H18 | `MemberArea.tsx:493-503` | Header: logo and a "Create a post" button | Logo, then two icon buttons: **Insights** (`aria-label` and tooltip "Insights"), **Settings** ("Settings"). No + Create in the header | Brief: header icons; Create stays in the navigation | N | |
| H19 | `pages.tsx:249-250` | "Loading your feed…" | "Loading Home…" | Home, not feed | T | |
| H20 | `pages.tsx:287-288`, `pages.tsx:579-581` | "Your feed is quiet" / "Follow people to see their posts here, newest first. Nobody is added to your feed for you." | Superseded by D6.2 (approved): "Your feed is quiet" / "Your feed. Your connections." Button "Discover people" | Shorter; the guarantee is in the tour (D6.3) and Help (D6.5) | T, R, P | |
| H21 | `pages.tsx:269-270` | "Nothing new yet" / "You follow 3 people, and they haven't posted yet. Their posts will appear here, newest first." | "Nothing new yet" / "The 3 people you follow haven't posted yet." | Reduction | R | |
| H22 | `pages.tsx:257-258` | "Your Clique is quiet" / "My Clique shows posts from the creators you chose for your Clique, newest first. Add creators you follow to see them here." | "Your Clique is empty" / "Add creators you follow to see their posts here." Button "Add to Clique" | Reduction; one Clique verb | T, R | |
| H23 | `pages.tsx:226` | "Manage Clique" | "Edit Clique" | Matches the Clique row button | T | |
| H24 | `pages.tsx:418, 423` | "Add to Clique" / "Edit Clique" | Unchanged | Already canonical | T | |
| H25 | `pages.tsx:160` | "Show older shares" | "Show older reposts" | Repost vs Share | T | |
| H26 | `components.tsx:336-339` | "[Name] shared", "[Name] and 2 others shared", fallback "Shared" | "[Name] reposted", "[Name] and 2 others reposted", fallback "Reposted" | Repost is the in-app action (Rules 1.1 §2 calls it Repost) | T | |
| H27 | `guide.tsx:203-232` | Checklist "Getting started 2 of 5" / "2 of 5 done. Ticked off from what you actually do." | "Getting started · 2 of 5" (no second line) | Reduction | R | |
| H28 | `guide.tsx:44-50` | "Follow 3 people you value" / "Start with people who post about Food. Their new posts appear on Home, newest first. Nobody is added for you." | "Follow 3 people" / "Start with Food." Button "Discover Food" | One line | R | |
| H29 | `guide.tsx:53-57` | "Add a creator to your Clique" / "Following someone doesn't add them to your Clique: you choose who's closest, and their posts come first." (+ legacy goal sentence) | "Add a creator to your Clique" / "Their posts come first. Points there count 5× after 24 hours." Remove the supporter goal sentence while the unified economy is on | Shows the benefit; removes a pre-1.1 goal | R, T | REWARD |
| H30 | `guide.tsx:66-67` | "Support a post you value" / "Leave a thoughtful comment, save it or share it. It helps the creator grow, and it is recognized in My Split." | "Earn your first points" / "Save, comment on or repost a post you value." | Says the outcome; canonical verbs | T, R | |
| H31 | `guide.tsx:75` | "Optional: supporter earnings never need a post. The goals toward creator earnings start here, and your post goes into your followers' Home feeds." | "Optional. Your post goes to your followers' Home." | Pre-1.1 goal language; jargon | T, R | REWARD (creator goals still exist in Rules §6; their explanation moves to Help) |
| H32 | `guide.tsx:85` | "Add a short bio or your interests, so people know what you post about and Discover can suggest the right people." | "Add a bio or interests so the right people find you." | Reduction | R | |
| H33 | `tour.tsx:220-222` | "New here? Take the tour" / "Eight short stops, from Home to My Split. About a minute." | "New here? Take the tour" / "One minute. Learn by doing." | Matches the interactive tour (N5) | N, R | |
| H34 | `official.tsx:62-63` | "From Splitpost" / "Official updates, shown apart from the people you follow" | "From Splitpost" (no subline) | Label is self-explanatory | R | |
| H35 | `content.tsx:750` | "You came to Splitpost for [Name]. Follow them to see their posts on Home." | "You joined for [Name]. Follow them?" | Reduction | R | |

### 2.3 Post card, Repost and Share

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| P1 | `content.tsx:550` | One "Share" button opens a three-option sheet | Two buttons on the card: **Repost** (icon and label; "Reposted" when done) and **Share** (opens Share sheet with "Share outside Splitpost" and "Copy link") | Brief: Repost restored as its own action; separates in-app distribution from links | N, T | REWARD |
| P2 | `content.tsx:571-572` | "Share with my followers" / "It moves to the top of your followers' Home once, as "Ada shared"." | Repost confirm (first time only, then one tap): "Repost to your followers?" / "It goes to the top of their Home once, credited to [Creator]." Buttons "Repost", "Cancel" | Distribution in one line; no view promise (D3) | N, T | |
| P3 | `content.tsx:363-366` | "Earns 5 Connection Points when you share, once per post (25 in your Clique after 24 hours), within 3 a day and the daily limits." | "+5 points, once per post. +25 in your Clique after 24 hours. Up to 3 a day." | Shorter; every condition kept | R | REWARD, SIGN-OFF |
| P4 | `content.tsx:571` | "Undo share" / "Takes your share back." | "Undo repost" / no lede | Repost vs Share | T, R | |
| P5 | `content.tsx:355`, toast at `content.tsx:436` | "Shared. It now appears in your followers' Home feeds." | "Reposted to your followers' Home." | Repost vs Share; Home not feed | T | |
| P6 | `content.tsx:433` | "Share undone." | "Repost undone." | Repost vs Share | T | |
| P7 | `content.tsx:555-556` | Sheet title "Share Ada's post" / "Ada stays credited wherever it goes." | "Share Ada's post" / "Ada stays credited." | Reduction | R | |
| P8 | `content.tsx:584-585` | "Share outside Splitpost" / "A link to your post, through your device's share options." | "Share outside Splitpost" / no lede | Self-explanatory | R | |
| P9 | `content.tsx:370, 374` | "Nothing for the share itself. Earns 5 Connection Points only when another signed-in member opens it and engages with the post." (and "Nothing for copying…") | "+5 points if a member opens it and engages. Nothing for sharing alone." (one line, under both options) | Said twice; shorter, same condition | R | REWARD, SIGN-OFF |
| P10 | `content.tsx:597` | "A link credited to you." | "Your link, credited to you." | Minor clarity | R | |
| P11 | `content.tsx:354`, toast at `content.tsx:479` | "Link copied" / "Sharing earns no points by itself. You earn Connection Points when someone you shared with opens it on Splitpost and engages with the post." | "Link copied" / "Points come when a member opens it and engages." | Reduction | R | REWARD, SIGN-OFF |
| P12 | `content.tsx:477` | "Link shared" | "Shared" | Shorter | R | |
| P13 | `content.tsx:561` | "You switched public previews off, so only members can open this link. You can switch them back on in Privacy, sharing and ads." | "Public previews are off. Only members can open this link. Change in Settings." | Shorter | R | PRIVACY, SIGN-OFF |
| P14 | `content.tsx:606` | "Couldn't copy the link. Try again, or copy it from your browser's address bar after opening the post." | "Couldn't copy. Try again." | Reduction | R | |
| P15 | `connection.tsx:293-299` | Potential points line: "Save +2 · Comment +3 · Repost +5 · Share +5 · Watch +3" | "Save +2 · Comment +3 · Repost +5 · Watch through +3". Drop "Share +5" from the card line | Share earns only downstream; showing it beside Repost implies a click earns | T, R | REWARD |
| P16 | `components.tsx:590` | "Join Clique" | "Add to Clique" | "Join" implies joining their group | T | |
| P17 | `components.tsx:585` | Toast "Added to your Clique!" | "Added to your Clique" | Tone | R | |
| P18 | `components.tsx:692` | "You're following Ada. Their new posts will appear on Home, newest first. Join their Clique to keep them close." | "Following Ada. Add her to your Clique to see her posts first?" (neutral pronoun: "Add to your Clique to see their posts first?") | One Clique verb; shorter | T, R | |
| P19 | `components.tsx:623, 667` | "In Clique" and "In your Clique" | "In your Clique" everywhere | One term | T | |
| P20 | `components.tsx:620`, `relationships.tsx:226` | "Removed from your Clique. You still follow Ada." | Unchanged | Already clear | | |
| P21 | `pages.tsx:1061`, `inlineComments.tsx:121` | "Reply to Ada…" | Unchanged | Approved (UX-07) | | |
| P22 | `postInsights.tsx:61` | `aria-label` "How this post is doing" | "Post insights" | Matches N6 | N, T | |

### 2.4 Post Insights (sheet) and Insights page

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| I1 | `postInsights.tsx:99` | Sheet "How this post is doing" | "Post insights" with tabs **Overview**, **Audience**, **Attention** (N6) | New structure | N | |
| I2 | `postInsights.tsx:18` | "A view counts when at least half of a post is on screen for two seconds, or when someone opens it. Each person counts once, however often they look." | Behind an info button "How we count": "A viewer saw at least half the post for 2 seconds, or opened it. Each person counts once." | Definition one tap away | P, R | |
| I3 | `postInsights.tsx:19` | "Engaged viewers commented, saved, shared or watched a video through." | "Engaged: commented, saved, reposted, shared or watched through." | Adds repost; canonical verbs | T | |
| I4 | `postInsights.tsx:20` | "Totals only. Splitpost never shows who viewed your posts." | "Totals only. We never show who viewed." | Shorter, same promise | R | PRIVACY, SIGN-OFF |
| I5 | `postInsights.tsx:158-160` | "Insights appear once 5 people have viewed this post" / "Small numbers could tell you who looked, so nothing is shown until then." | "Insights show after 5 viewers" / "This protects viewers' privacy." | Shorter, same reason | R | PRIVACY, SIGN-OFF |
| I6 | `postInsights.tsx:181` | "Unique viewers" | "Viewers" | Views vs viewers: the tile counts people | T | |
| I7 | `postInsights.tsx:182` | "Engaged viewers" | "Engaged" | Reduction | T | |
| I8 | `postInsights.tsx:183` | "Viewed without interacting" | "Viewed only" | Plain | T | |
| I9 | `postInsights.tsx:186` | "Who they were, at the time they viewed:" | Audience tab subtitle: "When they viewed" | Reduction | R | |
| I10 | `postInsights.tsx:189, 191` | "Not following you" / "Everyone else" | "Not following" / "Not in your Clique" | Pairs read clearly | T | |
| I11 | `pages.tsx:1256` | Profile Insights card "Reached" | "Viewers" | Reach vs viewers | T | |
| I12 | `pages.tsx:1258` | "Connections" | "Engaged" | Founder metric name leaking into member UI | T | |
| I13 | `pages.tsx:1267` | "How your posts and your support are doing, and what to try next. Only you see this. Last 7 days." | "Last 7 days. Only you see this." | Reduction | R | PRIVACY |
| I14 | `insights.tsx:344` | Title "Your Insights" / "How your posts and your support are doing, and what to try next. Only you see this." | "Insights" / "Only you see this." | Reduction | R | PRIVACY |
| I15 | `insights.tsx:79-87, 264` | Tag "Actual" on every section | Remove the tag (all Insights figures are measured); keep "Simulated" and "Non-binding" | "Actual" collides with "actual vs simulated earnings" | T | REWARD |
| I16 | `insights.tsx:381, 388` | Section "Reach" | "Reach" (kept) | Canonical | | |
| I17 | `insights.tsx:391-393` | "Posts" / "Followers" / "Saw a post" | "Posts" / "Followers" / "Viewers" | Viewers | T | |
| I18 | `insights.tsx:397-408` | "Available: 100%. Your posts were in all 12 followers' Home feeds. Being available doesn't mean being seen." / "Reached: 58%. 7 of 12 actually viewed a post." | "7 of 12 followers saw a post (58%)." Definition of "in Home ≠ seen" moves to Help | Show, then mean; reduction | R, P | |
| I19 | `insights.tsx:355` | "Audience, last 30 days" | "Viewers, last 30 days" | Matches tiles | T | |
| I20 | `insights.tsx:471` | "Views count opened posts. Reading time in the feed isn't measured yet." | "Viewers, not views. Total views arrive in January." | **Contradicts** the viewer definition (I2) | T | |
| I21 | `insights.tsx:438` | "Your posts that travel furthest will be listed here, with their views, comments, saves, reposts and shares." | "Your top posts will show here." | Reduction; avoids "views" | R, T | |
| I22 | `insights.tsx:448` | "Your posts that travelled furthest" | "Top posts" | Reduction | R | |
| I23 | `insights.tsx:545, 552` | Section "Connection" | "Returning followers" | "Connection" clashes with Connection Points and Score | T | |
| I24 | `insights.tsx:555-558` | "Connections this week" / "Last week" / "Active Supporters" / "Came back on 2+ days" | "Engaged followers this week" / "Last week" / "Active supporters" / "Came back 2+ days" | Same | T | |
| I25 | `insights.tsx:562` | "A connection is a follower who commented, saved, reposted, shared or opened one of your posts. Reading time in the feed isn't measured yet, so this can…" | Move to info button: "Followers who commented, saved, reposted, shared or opened a post." | P | P, R | |
| I26 | `insights.tsx:126, 130` | "4 followers connected with your posts this week (commented, saved, reposted, shared or opened one), up 2 on last week." | "4 followers engaged this week, up 2." | Reduction | R | |
| I27 | `insights.tsx:576` | Section "Your support" | "Your contributions" | Contribution = what earns | T | |
| I28 | `insights.tsx:583` | "Creators you connected with this week" | "Creators you engaged with this week" | Same | T | |
| I29 | `insights.tsx:618, 624` | Section "Monetization" | "Creator share" (with Simulated tag) | Jargon | T | REWARD |
| I30 | `insights.tsx:144` | "Ads shown with your posts would earn you $1.20 for November." | "Simulated creator share for November: $1.20." | Never "earn you" for simulated money | T | REWARD |
| I31 | `insights.tsx:649` | "Ads placed with your posts are shared between you, the fan rewards pool and Splitpost. Your simulated share is in My Split." | "Your simulated share is in My Split." Split explanation to Help | Reduction | R, P | REWARD, SIGN-OFF |
| I32 | `insights.tsx:368` | "Your simulated rewards, Connection Points and goals are in My Split." | "Points and simulated rewards are in My Split." | Remove "goals" | T | |
| I33 | `insights.tsx:119` | "Share your best post outside Splitpost: shared links bring new followers." | Unchanged | Correct use of Share | | |
| I34 | `insights.tsx:135` | "Thank your Active Supporters by name; they are the people most likely to join your Clique." | "Thank your active supporters by name." | Wrong direction: they add you to *their* Clique | T, R | |
| I35 | `insights.tsx:171` | "Thoughtful comments, saves, reposts and shares are what creators feel most." | "Comments, saves and reposts help creators most." | Canonical | T | |

### 2.5 My Split

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| S1 | `split.tsx:58` | "What you did, what it earned, and where it leads." | "Your points, rewards and how to earn more." | Names the four questions (N7) | R, N | |
| S2 | `splitNarrative.tsx:26-30` | Step rail: Activity → Contribution → Connection Points → Reward eligibility → Earnings | Remove the rail; the page answers four questions in order (N7). If kept: "Points → Qualify → Rewards" | Text-heavy; five abstract nouns | R | |
| S3 | `splitNarrative.tsx:126` | "Connection Score · lifetime" | "Connection Score" | Brief | T | |
| S4 | `splitNarrative.tsx:117-121` | "+18 today · +240 this month · 49% to 2,500" | "+18 points today · +240 this month" and the target moves to the Qualify card | Score vs points; one place for qualifying | T | |
| S5 | `splitNarrative.tsx:150` | "Connection Points · recognized" | "Connection Points" | Retired term | T | |
| S6 | `splitNarrative.tsx:242` | "Where your points came from" | "Where your points came from" (kept) | Clear | | |
| S7 | `splitNarrative.tsx:250` | "No points yet. Save, comment on or share a post you value, and your first Connection Points show here." | "No points yet. Save, comment on or repost a post to start." | Canonical verbs | T, R | |
| S8 | `splitNarrative.tsx:272` | "Recent: your latest activity only, so it may not add up to your score. Points waiting for review aren't included." | "Recent activity only." | Reduction until B7 totals ship | R | |
| S9 | `splitNarrative.tsx:316, 340` | "Reward eligibility" | "Qualifying" | Plain; one word for the question | T | |
| S10 | `splitNarrative.tsx:280-283` | "Not qualified yet" / "Under review" / "Qualified" / "Not approved" | "In progress" / "Under review" / "Qualified" / "Not approved" | Positive first state | T | REWARD |
| S11 | `splitNarrative.tsx:325` + `split.tsx:173` | "1,225 of 2,500 Connection Points." + "Reach 2,500 Connection Points; then Splitpost reviews your account, and your settled rewards unlock. 1,275 to go." | "1,225 of 2,500" (bar) / "1,275 to go. Then we review your account and unlock your rewards." | One line, conditions kept | R | REWARD, SIGN-OFF |
| S12 | `split.tsx:164` | "You've reached 2,500 Connection Points. Splitpost is reviewing your account; if it's approved, all your settled rewards unlock, and later months unlock as they settle." | "You reached 2,500. We're reviewing your account. If approved, your rewards unlock." | Reduction | R | REWARD, SIGN-OFF |
| S13 | `split.tsx:167` | "Qualified. Release is paused while a review or hold is in place; your qualification is kept." | "Qualified. Unlocking is paused during a review. You keep your qualification." | Plain | R | REWARD |
| S14 | `split.tsx:168` | "Qualified. Your settled rewards are unlocked, and later months unlock as they settle." | "Qualified. Your rewards are unlocked. New months unlock as they settle." | Reduction | R | REWARD |
| S15 | `split.tsx:170` | "Your account wasn't approved after review, so your settled rewards stay locked. To appeal, send us a message through Feedback." | "Not approved after review. Your rewards stay locked. Appeal through Feedback." | Reduction | R | REWARD, SIGN-OFF |
| S16 | `splitNarrative.tsx:331` | "1,240 Connection Points not yet settled. Points settle monthly." | "1,240 points settle at month end." | Reduction | R | REWARD |
| S17 | `splitNarrative.tsx:404` | Panel "Rewards" + Simulated tag | "Your rewards" + Simulated tag | Clear owner | T | |
| S18 | `splitNarrative.tsx:406-408` | "Locked until you qualify" / "Unlocked" / "On hold" | Unchanged | Canonical | | REWARD |
| S19 | `splitNarrative.tsx:412` | "Creator share, estimated" | "Creator share, estimate" | Minor | T | REWARD |
| S20 | `splitNarrative.tsx:393, 416-417` | "Simulated supporter rewards, settled monthly; the creator share from ads shown with your posts is estimated until the month closes. Points have no fixed cash value and nothing is paid during early access." | "Simulated. Nothing is paid. Points have no cash value." Detail to Help: "How rewards work" | Reduction; keeps all three facts | R, P | REWARD, SIGN-OFF |
| S21 | `splitNarrative.tsx:450` | "Simulated rewards aren't switched on yet. Your contributions are still recognized." | "Rewards aren't on yet. Your points still count." | Plain | R, T | |
| S22 | `splitNarrative.tsx:566` | "Your contributions will be listed here, newest first: thoughtful comments, saves, shares, videos you watch through and qualified referrals." | "Your points will show here." | Reduction | R | |
| S23 | `splitNarrative.tsx:608` | "Likes, posting, following and ad views earn no points. Each action earns once, within your daily limits." | "Likes and posts don't earn. Each action earns once, within daily limits." Following and ad views move to Help | Reduction | R, P | REWARD, SIGN-OFF |
| S24 | `pointsLabels.ts:12` | "Thoughtful comment" | "Meaningful comment" | Rules term | T | |
| S25 | `pointsLabels.ts:13` | "Watched a video through" | "Watched through" | Canonical | T | |
| S26 | `pointsLabels.ts:14` | "Shared with your followers" | "Repost" | Repost vs Share | T | |
| S27 | `pointsLabels.ts:15` | "Shared outside Splitpost" | "Share (someone engaged)" | Shows why it earned | T | REWARD |
| S28 | `pointsLabels.ts:54-57` | Sources "Thoughtful comments", "Videos watched", "Shares with followers", "Shares outside Splitpost" | "Comments", "Videos watched through", "Reposts", "Shares" | Canonical | T | |
| S29 | `pointsLabels.ts:94` | Tag "Waiting for review" | Unchanged (canonical) | | | REWARD |
| S30 | `connection.tsx:439` | "Ways to Earn" | Replaced by "Earn more" card that opens "Boost your score" (N4) | One place for how to earn | P, N | |
| S31 | `connection.tsx:444` | "Earn 5× Connection Points when you engage with your Clique." | In Boost: "Your Clique: 5× points after 24 hours." | Wait condition was missing here | T | REWARD |
| S32 | `connection.tsx:459` | "Rewarded up to 5 times a day" | "Up to 5 a day" | Reduction | R | REWARD |
| S33 | `connection.tsx:470-471` | "At most 200 Connection Points a day in all. Only what Splitpost's servers record counts. Each contribution counts once, daily limits apply, and points for content that is deleted or removed are reversed." | "Up to 200 points a day. Removed content loses its points." Server sentence moves to Help | Reduction; both conditions kept | R, P | REWARD, SIGN-OFF |
| S34 | `connection.tsx:425` | "Sharing a link earns nothing by itself. The points come when someone you shared with opens it on Splitpost and engages with the post." | "Earns when a member opens your link and engages." | Reduction | R | REWARD, SIGN-OFF |
| S35 | `connection.tsx:426` | "Once per video, when at least nine tenths of it has played on Splitpost while the page was open. Videos under 10 seconds and your own videos don't count." | "Watch 90% of a video, 10 seconds or longer. Not your own." | Reduction; all conditions kept | R | REWARD, SIGN-OFF |
| S36 | `connection.tsx:427` | "Reviewed by Splitpost before the points are awarded." | "Awarded after a review." | Reduction | R | REWARD |
| S37 | `connection.tsx:375` | "Connection Journey" | "Levels" | Plain | T | |
| S38 | `connection.tsx:141-142` | "75 points to Level 2, Connector" / "You've reached Champion, the top level. Your score keeps growing as you connect." | "75 points to Connector" / "Top level reached. Your score keeps growing." | Reduction | R | |
| S39 | `connection.tsx:412` | "Where everyone starts" / "From 100 points" | "Start" / "100 points" | Reduction | R | |
| S40 | new, under Levels | (none) | "Levels are recognition only. Reaching Influencer isn't qualifying: that needs a review." | Influencer threshold equals the 2,500 target; prevent confusion (Q4) | T, N | REWARD |
| S41 | `split.tsx:98` | "Your simulated earnings" | "Creator share" (only shown when there is one) | Supporter rewards are already in the rewards card | T, R | REWARD |
| S42 | `split.tsx:579, 587` | "Your simulated creator share" / "Ads placed with your posts are shared between you, the fan rewards pool and Splitpost. Ads elsewhere in the app aren't part of creator shares." | "Creator share" + Simulated / move the second sentence to Help | Reduction | R, P | REWARD, SIGN-OFF |
| S43 | `split.tsx:111` + `connection.tsx:495-507` | "Referrals" / "Registering or verifying an email alone earns nothing. A referral qualifies when the person you invited completes the qualification steps, and every qualified referral is reviewed by Splitpost before its points are awarded (+20 Connection Points)." | "Invite friends" / "+20 points when a friend joins, follows a creator and passes review." | Plain; conditions kept | T, R | REWARD, SIGN-OFF |
| S44 | `connection.tsx:487-490` | Stages "Registered", "Email verified", "Pending qualification", "Qualified" (note "Waiting for review"), "Points awarded" | "Joined", "Email confirmed", "In progress", "Waiting for review", "Points awarded" | Avoid two meanings of "qualified" | T | REWARD |
| S45 | `split.tsx:880` | "Share your personal link with an adult who would enjoy the creators you follow. When they join through it and follow a creator, that's a direct contribution to that creator's growth." | "Invite an adult you know who'd enjoy Splitpost." | Reduction; adult rule kept | R | LEGAL, REWARD, SIGN-OFF |
| S46 | `split.tsx:905` | "Places in the pilot are limited and registration can be paused. People can only join through a valid link. Rewards for referrals are simulated and not yet switched on." | Keep one line: "Places are limited. Links can stop working." Remainder to Help | Reduction | R, P | REWARD, SIGN-OFF |
| S47 | `split.tsx:486-544` | "How My Split works": 3-point intro, 7 expandables, "The words on this page" glossary | Move to Help as "How rewards work" (section 3). My Split keeps a single link "How rewards work" | Biggest text block on the page | P | REWARD, SIGN-OFF (moves material conditions one tap away) |
| S48 | `split.tsx:276` | "During the pilot all rewards and values are simulated. Connection Points have no cash value and nothing is paid out." | Keep, as the page's one disclosure, shortened: "All rewards are simulated. Points have no cash value. Nothing is paid." | Duplicates S20; keep one | R | REWARD, SIGN-OFF |
| S49 | `split.tsx:139` | "Connection Points recognize how you help creators grow. Your lifetime Connection Score adds up every contribution once and never resets. Levels are recognition only." | (Help) "Your Connection Score adds up all the points you keep. It never resets." | Remove "lifetime" | T | |
| S50 | `split.tsx:143` | "Supporter rewards: each month, the simulated fan rewards pool is shared across the Connection Points that haven't been settled yet…" | (Help) "Each month, the simulated rewards pool is shared across everyone's unsettled points. No pool, no rewards that month; your points carry forward. Points on hold wait." | Plain | T, R | REWARD, SIGN-OFF |
| S51 | `split.tsx:360-362` | "Support a post you value" / "A thoughtful comment, a save, a repost or a share is recognized." | Replaced by Boost (N4) | One place | P | |

### 2.6 Onboarding: setup and the tour

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| O1 | `MemberArea.tsx:370-371` | "Your profile is ready" / "Choose how people will see you. Next, a few optional questions help you find people to follow." | "Choose your name" (no status box) | Reduction | R | |
| O2 | `MemberArea.tsx:445` | "The name people see on your posts. You can change both later." | "Shown on your posts. Change it any time." | Reduction | R | |
| O3 | `profileDetails.tsx:266` | "Choose what you love so we can help you find your people." | "Pick what you love." | Reduction | R | |
| O4 | `profileDetails.tsx:97` | "We suggest at least 3. You can choose up to 5, and change them any time." | "Pick 3 or more (up to 5)." | Reduction | R | |
| O5 | `profileDetails.tsx:313` | "Your profile is saved. You can change it any time from Profile." | "Saved." | Reduction | R | |
| O6 | `profileDetails.tsx:316` | "No suggestions yet. As more members join, people who share your interests will appear here." | "No suggestions yet. Check Discover later." | Reduction | R | |
| O7 | `profileDetails.tsx:322` | "Go to my feed" | "Go to Home" | Home, not feed | T | |
| O8 | `onboarding.tsx:71` | "They invited you to Splitpost. Follow them if you'd like their posts in your Following feed." | "They invited you. Follow to see their posts on Home." | Home, not feed | T, R | |
| O9 | `onboarding.tsx:84` | "No problem. You can follow them from their profile any time." | "You can follow them later." | Reduction | R | |
| O10 | `onboarding.tsx:108` | "You add value. A thoughtful comment, a save, a share, or bringing a friend who follows a creator all count." | (Help) "You contribute. Save, comment, repost, or invite a friend." | Canonical verbs | T | |
| O11 | `onboarding.tsx:115-117` | "…They add up to your lifetime Connection Score, and each month they share in the simulated fan rewards pool." | (Help) "They add up to your Connection Score and share in the monthly simulated rewards." | Remove "lifetime", "fan" | T | REWARD |
| O12 | `onboarding.tsx:123` | "My Split shows your share. During the pilot every value is simulated. Points are not money and nothing is paid." | (Help) "My Split shows your share. All rewards are simulated. Nothing is paid." | Reduction | R | REWARD, SIGN-OFF |
| O13 | `onboarding.tsx:150-152` | First post guide, three bullets ("Say hello…", "Pick a topic…", "It goes into your followers' Home feeds, newest first. Nothing is ranked or hidden, though who opens it is up to them.") | "Say hello. Add a topic so people find you." | Reduction | R | |
| O14 | `pages.tsx:625-626` | "Text, or one photo or video with an optional caption. It goes into the Home feed of everyone who follows you. Pick a topic so people who care about it can find it in Discover." | "Goes to your followers' Home. Add a topic to reach Discover." | Reduction; avoid "feed" | R, T | |
| O15 | `tour.tsx:49` | Home: "Posts from creators you follow, newest first. Nothing is boosted or hidden by an algorithm." | "Posts from people you follow, newest first. No algorithm." | Shorter | R | |
| O16 | `tour.tsx:55` | Discover: "New creators matched to your interests, with the reason shown on every post." | "New people, matched to your interests." | Reduction | R | |
| O17 | `tour.tsx:60-61` | "Following and your Clique" / "Follow creators to see their posts on Home. Add the creators you support most to your Clique." | "Your Clique" / "Add your favourite creators. Their posts come first." | Reduction | R | |
| O18 | `tour.tsx:66-67` | "Creating and engaging" / "Post from Create. Save, comment and share the posts you value: that support is what Connection Points recognize." | "Earn points" / "Save, comment and repost to earn. Likes don't earn." | Canonical; points vs engagement | T, R | REWARD |
| O19 | `tour.tsx:73-81` | "Save 2, meaningful comment 3, video completion 3, repost 5, verified external share 5, qualified referral 20. Likes earn nothing. At most 200 a day." | "Save +2 · Comment +3 · Watch through +3 · Repost +5. Likes earn nothing. Up to 200 a day." (Share and referral in Boost) | Server labels read as jargon ("verified external share") | T, R | REWARD |
| O20 | `tour.tsx:91-92` | "Your interactions with the creators in your Clique count 5 times, 24 hours after they join your Clique." | "Clique ×5. Points count 5× for creators in your Clique, after 24 hours." | "join your Clique" retired | T | REWARD |
| O21 | `tour.tsx:102` | "Your lifetime total. Supporters qualify for rewards at 2,500, after a review." | "All the points you keep. Reach 2,500 and pass a review to qualify." | Remove "lifetime"; keep review | T | REWARD |
| O22 | `tour.tsx:110` | "Your activity, points, eligibility and simulated rewards in one place. Points have no fixed cash value." | "Your points, rewards and how to earn more. Rewards are simulated." | Matches N7; no-cash-value line stays in My Split | R | REWARD, SIGN-OFF |
| O23 | `tour.tsx:315` | "Finish later" | "Skip" | Plain | T | |

### 2.7 Profile, Clique, Discover and Settings

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| F1 | `pages.tsx:754` | Profile tab "Shared" | "Reposts" (Q1) | Tab lists reposts only | T | |
| F2 | `pages.tsx:798` | "Only you can see this" | Unchanged | Required until the notice adds reposts | | PRIVACY |
| F3 | `pages.tsx:805-807` | "Nothing shared yet" / "When you share a post with your followers, it appears in their Home feeds and is listed here, newest first." | "No reposts yet" / "Posts you repost show here." | Repost vs Share | T, R | |
| F4 | `pages.tsx:855` | Count "Published content" | "Posts" | Plain | T | |
| F5 | `pages.tsx:853-854` | "In Cliques" / "Active supporters" | Unchanged | Canonical | | |
| F6 | `pages.tsx:691-692` | "Your posts will live here." / "Share what you know. It goes into the Home feed of everyone who follows you." | "No posts yet" / "Your first post goes to your followers' Home." | Reduction | R | |
| F7 | `pages.tsx:700` | "Ada hasn't posted yet. When they do, it will appear on your Home feed." | "Ada hasn't posted yet." | Reduction | R | |
| F8 | `pages.tsx:937-938` | "Profile link copied" / "Members of Splitpost can open it to see your profile." | "Profile link copied" | Reduction | R | |
| F9 | `pages.tsx:1239-1241` | "Only you see this" / "Your insights, help and settings. Other members never see this part of your profile." | Section removed from Profile: Insights and Settings move to the Home header icons (N1); Help stays a row in Settings | Brief: header icons | N, R | PRIVACY |
| F10 | `pages.tsx:1279-1282` | "Help & getting started" / "Getting started 2 of 5 · App tour · How Splitpost works" | "Help" / "Getting started, tour, how it works" | Reduction | R | |
| F11 | `pages.tsx:1300` | "Your Clique, saved posts, notices, blocked members and privacy are all here." | Remove | Repeats the list above it | R | |
| F12 | `pages.tsx:1226-1232` | Settings list "Your Clique", "Saved posts", "Notices", "Your account", "Privacy, sharing and ads", "Your data and privacy", "Advertise with Splitpost" | Group: **You** (Your account, Notices), **Content** (Your Clique, Saved posts), **Privacy** (Privacy, sharing and ads; Your data and privacy), **More** (Help, Send feedback, Advertise) | Scannable; Help moves in | P | PRIVACY |
| F13 | `pages.tsx:1324-1326` | "Sharing outside Splitpost, ad preferences and blocked members are in Privacy, sharing and ads" | Remove (Settings grouping covers it) | Repeated instruction | R | |
| F14 | `pages.tsx:493` | Catch up: "New posts first, oldest of them first, then earlier ones. New posts are marked as seen as you read them." | "Unseen posts first, in order." | Reduction | R | |
| F15 | `pages.tsx:1358` | "It may have been deleted, or the link may be wrong." | Unchanged | Fine | | |
| F16 | `pages.tsx:1361` | "Back to your feed" | "Back to Home" | Home | T | |
| F17 | `relationships.tsx:63` | "The creators you choose to keep closest, from the people you follow. Choose as many as you like. Their unseen posts come first on Home." | "Their new posts come first on Home. Points count 5× after 24 hours." | Show the benefit | R | REWARD |
| F18 | `relationships.tsx:67-68` | First-use tip: "Your Clique is the creators you want closest. Their new posts come first on Home, and supporting them is recognized in My Split. Add or remove people at any time." | Remove (repeats F17) | Repeated | R | |
| F19 | `relationships.tsx:242` | "Join Clique" | "Add to Clique" | One verb | T | |
| F20 | `relationships.tsx:89` | "Follow people first, then choose who belongs in your Clique." / "Add creators from Following below. You can change them at any time." | "Follow people first." / "Add creators from Following below." | Reduction | R | |
| F21 | `relationships.tsx:122` | "Everyone you follow. Unfollowing also removes someone from your Clique." | "Unfollowing also removes them from your Clique." | Reduction | R | |
| F22 | `relationships.tsx:384` | "Non-binding. Nothing is charged, now or later. This tells Ada and Splitpost what people would be willing to support." | Unchanged | Rules §9 disclosure | | LEGAL, REWARD |
| F23 | `discover.tsx:39` | "New creators matched to your interests. Never ranked by your Connection Score." | Superseded by D6.1 (approved): "Discover content that matches your interests." Ranking promise in Help (D6.5) | Reduction | R, P | |
| F24 | `discover.tsx:40-41` | "People to follow. Those who share your interests come first." / "Choose a topic to see its latest posts." | "People to follow." / "Latest posts by topic." | Reduction | R | |
| F25 | `discover.tsx:306, 469` | "You haven't chosen any interests yet, so these are recent posts from across Splitpost." | "Showing recent posts. Pick interests for a better match." | Next action | R | |
| F26 | `discover.tsx:351-352, 487-488` | "There are no recent posts from people you don't follow yet. Choose your interests, or browse a topic." | "Nothing new outside who you follow. Try a topic." | Reduction | R | |
| F27 | `discover.tsx:676` | "No recent posts in Food from people you don't follow yet. Posts from people you follow are on Home. Try another topic." | "Nothing new in Food. Try another topic." | Reduction | R | |
| F28 | `discover.tsx:316` | "You follow everyone on Splitpost so far. Their posts are in Home." | Unchanged | Approved reason text (UX-11) | | |
| F29 | `discoverSearch.ts:84` | "New on Splitpost, outside your interests" | "Outside your interests" | Reduction | R | |
| F30 | `discover.tsx:574` | "No other members yet. Invited members will appear here." | "No one else yet." | Reduction | R | |
| F31 | `governance.tsx:245` | "A moderator found it broke our community guidelines" | "…broke our Community Standards" | Name of the published document | T | LEGAL |
| F32 | `feedback.tsx:224` | "Your feedback helps us build a better experience for creators and fans." | "Tell us what to fix or improve." | "fans" retired | T, R | |
| F33 | `official.tsx:208` | "You get official updates in the From Splitpost space on Home. Unfollow any time." | "Official updates show on Home." | Reduction | R | |

### 2.8 Public screens (sign in, register, policy acceptance)

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| A1 | `SignInPage.tsx:51` | "For invited participants. Splitpost is invitation-only during the pilot, so there's no public sign-up." | "Splitpost is invitation only for now." | Reduction; "participant" retired | R, T | |
| A2 | `RegisterPage.tsx:248` | "You've been invited to a controlled pilot for adults. Create your account with your email address and a password." | Unchanged | Pilot disclosure | | LEGAL |
| A3 | `RegisterPage.tsx:257, 274` | Age confirmation; "I have read and agree to the Terms of Service, the Community Standards and the Rewards Rules, and I have read the Member Privacy Notice." | Unchanged | Legal | | LEGAL, PRIVACY |
| A4 | `MemberArea.tsx:331` | Age confirmation | Unchanged | Legal | | LEGAL |
| A5 | `policyUpdate.tsx:91-135` | "Updated Splitpost policies", "What changed", checkbox, "If you don't agree, you can sign out, or delete your account from your account settings." | Unchanged | Material change acceptance (Terms §14) | | LEGAL |
| A6 | `AccountPage.tsx:50` | "Back to your home" | "Back to Home" | Home | T | |
| A7 | `AccountPage.tsx:63` | "Sign out here, or everywhere you're signed in." | Unchanged | Fine | | |
| A8 | `PublicPostPage.tsx:119` | "Splitpost is a creator-first community, in a closed pilot for adults." | Unchanged | Public brand line | | LEGAL |
| A9 | `account.tsx:385, 417` | Delete account and closed balances text | Unchanged | Legal and privacy | | LEGAL, PRIVACY |

### 2.9 Errors and statuses that carry terminology

| # | Where | Now | Proposed | Why | Cat | Flag |
|---|---|---|---|---|---|---|
| E1 | `api.ts:1376` | "You can't repost your own post." | Unchanged | Correct use of Repost | | |
| E2 | `api.ts:1397` | "Choose creator, fan or both." | Retire the message if `invalid_identity` is no longer reachable; else "Choose creator, supporter or both." | "fan" retired | T | |
| E3 | `api.ts:1372` | "Follow this creator first. Your Clique only includes people you follow." | "Follow them first to add them to your Clique." | Reduction | R | |
| E4 | `api.ts:1373` | "Your Clique is full for now. Remove someone from it, then try again." | "Your Clique is full. Remove someone first." | Reduction | R | |
| E5 | `api.ts:1443` | "You can't post, comment or repost while a restriction is in place. Your notices say when it ends." | Unchanged | Standing notice | | LEGAL |
| E6 | `api.ts:1504` | `media_unreachable` (54 words) | "Photos and videos aren't loading. Text still works. Try again soon (code MEDIA-UNREACHABLE)." | Reduction | R | |
| E7 | `api.ts:1497` | `video_hevc` (45 words) | "This video format (HEVC) won't convert here. Set your camera to Most Compatible and try again." | Reduction | R | |

### 2.10 Legacy goals copy (pre-Rules 1.1)

While `unified_economy` is on, supporters have no goals (Rules 1.1 §6). The
following still render goal language in some paths. **No rewrite proposed:
retire from member UI** once the unified economy is permanent; keep the
creator goals (Rules §6) explained in Help only.

| # | Where | Now | Proposed | Flag |
|---|---|---|---|---|
| G1 | `recognition.tsx:98-165, 282-283` | "Goal complete: …", "It counts toward your supporter goals", "All 5 supporter goals met" | Remove supporter goal toasts when unified; creator goal toast becomes "Post published" | REWARD |
| G2 | `journey.tsx:157-179` | "It's one of the N goals toward supporter earnings…", "is one of your supporter goals" | Remove when unified | REWARD |
| G3 | `split.tsx:419-468` (`HOW_IT_WORKS`), `split.tsx:355` | Two independent qualifications with goals; "No goal is waiting on you right now" | Replaced by the unified Help article (section 3) | REWARD, SIGN-OFF |
| G4 | `progression.tsx:199-216, 245` | `REVIEW_RULE`, status lines, "Supporter earnings" | Creator side only, in Help | REWARD |
| G5 | `onboarding.tsx:117` | "Some, like a referral, become redeemable after a quick review." | Remove (only the non-unified path) | REWARD |

### 2.11 New feature copy

**N1. Home header.** Icons only, each with `aria-label` and tooltip:
"Insights", "Settings". No + Create in the header (Create stays in the
navigation). Unread notices: a dot on Settings, `aria-label` "Settings, 1 new
notice".

**N2. Repost** (see P1 to P6, F1, F3). Card button "Repost" / "Reposted".
First repost only: "Repost to your followers? It goes to the top of their
Home once, credited to [Creator]." Toast: "Reposted to your followers'
Home." Then, only after the server confirms the award: "+5 points". Undo:
"Undo repost" / toast "Repost undone." Own post: button hidden. Restricted:
existing E5 message.

**N3. Share sheet.** Title "Share [Name]'s post". Options "Share outside
Splitpost", "Copy link". One line under both: "+5 points if a member opens
it and engages. Nothing for sharing alone." `REWARD`

**N4. Boost your score.** Entry: the score sheet (H15) and My Split "Earn
more". Sheet title "Boost your score".

| Line | Copy |
|---|---|
| Lede | "Earn more points by supporting creators." |
| Rows (server figures) | "Repost a post · +5" / "Comment · +3" / "Watch a video through · +3" / "Save a post · +2" / "Invite a friend · +20 after review" |
| Clique row | "Your Clique · 5× points after 24 hours" with button "Add to Clique" |
| Share row | "Share outside Splitpost · +5 when someone engages" |
| Limits | "Up to 200 points a day, 100 from one creator. Likes and posts don't earn." `REWARD` |
| At the limit | "Daily limit reached. Points restart tomorrow." |
| Footer | "How points work" (link to Help) |

Never mention the comment length rule here (UX-07: nothing to game).

**N5. Interactive tour.** Eight stops, each one line plus a "Try it" prompt
that completes the stop when done (or Next to skip).

| Stop | Title | Line | Try it |
|---|---|---|---|
| 1 | Home | "Posts from people you follow, newest first. No algorithm." | "Scroll Home" |
| 2 | Discover | "New people, matched to your interests." | "Open Discover" |
| 3 | Your Clique | "Add your favourite creators. Their posts come first." | "Add someone to your Clique" |
| 4 | Earn points | "Save, comment, watch and repost to earn. Likes don't earn." | "Save a post" |
| 5 | Repost or Share | "Repost puts a post in your followers' Home. Share sends a link outside." | "Tap Repost" |
| 6 | Clique ×5 | "Points count 5× for creators in your Clique, after 24 hours." | none |
| 7 | Connection Score | "All the points you keep. Reach 2,500 and pass a review to qualify." | "Tap your score" |
| 8 | My Split | "Your points, rewards and how to earn more. Rewards are simulated." | "Open My Split" |

Offer: "New here? Take the tour" / "One minute. Learn by doing." Buttons
"Not now", "Start". During: "Skip", "Next", last "Done". Replay entry in
Help: "Take the tour again".

**N6. Post Insights.** Sheet "Post insights", tabs:

| Tab | Tiles | Note |
|---|---|---|
| Overview | "Viewers", "Engaged", "Engagement rate", "Reposts" | Info button: viewer definition (I2) |
| Audience | "Followers" / "Not following"; "In your Clique" / "Not in your Clique" | "When they viewed" |
| Attention | "Engaged" / "Viewed only"; video posts: "Watched through" | "Total views and reading time aren't measured yet." |

Below threshold (every tab): "Insights show after 5 viewers. This protects
viewers' privacy." Footer: "Totals only. We never show who viewed."
`PRIVACY`

**N7. My Split, simplified.** Four cards, in order, each answering one
question:

| Card | Question | Show | Mean | Do |
|---|---|---|---|---|
| Your points | How many points? | "Connection Score 1,225" · "+18 points today · +240 this month" | "Level: Contributor" | "See activity" |
| Qualifying | How close am I? | Bar "1,225 of 2,500" | "1,275 to go. Then we review your account." | "How qualifying works" (Help) |
| Your rewards (Simulated) | What have I earned? | "Locked $0.42 · Unlocked $0.00 · On hold $0.00" (+ "Creator share" if any) | "Simulated. Nothing is paid." | "How rewards work" (Help) |
| Earn more | How do I earn more? | Top 3 rows from N4 | "Your Clique earns 5× after 24 hours." | "Boost your score" |

Then: Activity (5 latest, "Show all"), Levels, Invite friends, and the one
disclosure line (S48). `REWARD`

### 2.12 Founder decisions, December 1 (approved)

These rows are **approved** (founder, December 1) and implemented on
`claude/sp-ux-001-r2-amend`. Where a row above proposed something else, this
section wins.

| # | Where | Approved copy | Notes | Flags |
|---|---|---|---|---|
| D2.1 | `covers.tsx`, cover button | "Add cover" (no cover yet) / "Edit cover" (a cover set) | Approved verbatim | |
| D2.2 | `covers.tsx`, cover editor | "Reposition" | Approved verbatim | |
| D2.3 | `covers.tsx`, remove confirmation | "Remove your cover? The Splitpost cover will show instead." | Approved verbatim | |
| D3.1 | `postInsights.tsx`, the eye on other members' posts (5 or more viewers) | Visible number (compact, e.g. "48", "1.2k"); accessible name and tooltip "48 viewers" | A plain label, not a control. Below 5 viewers: no eye at all on other members' posts. Never "views", never 0, never an estimate | PRIVACY (notice line pending, F2) |
| D3.2 | `postInsights.tsx`, the eye on your own posts | From 5 viewers: number, named "48 viewers, see Post insights"; below 5: no number, named "Post insights: how this post is doing" | Opens Post Insights (creator only), as before | PRIVACY |
| D3.3 | `postInsights.tsx`, `insights.tsx` | Unique metric: "Viewers" (definition: "A viewer saw at least half the post for 2 seconds, or opened it. Each person counts once."). Total views: "Not measured yet". Hub line: "Viewers: each person counts once. Total views: Not measured yet." Post Insights note: "Total views and reading time: Not measured yet." | Replaces I20's proposal ("Viewers, not views. Total views arrive in January.") | |
| D5.1 | `insights.tsx`, Audience | (removed) the "Non-binding · N people say they would support your work: N at $5 a month… Nothing is charged." line | No monetary support intention on the Insights hub | REWARD |
| D5.2 | `splitNarrative.tsx`, What you've earned | Group headings "Actual income" (tag Actual; sub-row "Paid to you") and "Simulated earnings" (tag Simulated; sub-rows "Not settled yet" and "Settled", or "Accumulated so far" without the one-currency economy) | The three founder labels are the top level; the former groups are sub-rows | REWARD |
| D5.3 | `splitNarrative.tsx`, below What you've earned, collapsed by default | Title "Potential monthly support" with tag "Non-binding". Line: "Non-binding expressions of interest. Not earnings, a subscription, a commitment or a payment." Rows: "People who said they would support you · N", then "$3 a month", "$5 a month", "$10 a month", "Not sure yet" with their counts (only those above 0). Empty: "Nobody has said so yet." | Kept apart from Actual income and Simulated earnings; the founder views are unchanged | REWARD, LEGAL |
| D6.1 | `discover.tsx`, For you purpose | "Discover content that matches your interests." | Replaces "New creators matched to your interests. Never ranked by score." (F23) | |
| D6.2 | `pages.tsx`, empty Home (and its fallback) | Title "Your feed is quiet" (unchanged); line "Your feed. Your connections."; button "Discover people" (unchanged) | Replaces "Follow people to see their posts here, newest first. Nobody is added for you." (H20) | |
| D6.3 | `tour.tsx`, Home stop | "Posts from the people you choose to follow, newest first. Your feed, your connections." | The guarantee, once, positively | |
| D6.4 | `tour.tsx`, Discover stop | "New people, matched to your interests. Every creator gets a fair turn, and every post says why you're seeing it." | Replaces "… nothing is ranked by anyone's score." | |
| D6.5 | `guide.tsx`, Help card "How Home and Discover work" | "Home. Posts from the people you choose to follow, newest first. Your feed, your connections." / "Discover. New people matched to your interests, with a fair turn for every creator. A few recent reposts can move a post up a place or two; popularity, scores and rewards never set the order." | Said once in Help; the getting-started step no longer repeats "Nobody is added for you." | |

Counts (section 5) are those of the original register; this section adds 14
approved rows.

---

## 3. Explanations to move out of main screens

| What | From | To |
|---|---|---|
| Score definition ("after any reversals", never resets) | Score sheet lede `connection.tsx:243` | Help: "How your score works" |
| Clique ×5 detail and wait | Score sheet `connection.tsx:265`; Ways to Earn `connection.tsx:444` | Boost your score (N4); tour stop 6 |
| Points schedule, per-action notes, "only what the servers record counts" | Ways to Earn `connection.tsx:431-475` | Boost your score (N4); Help: "How points work" |
| Video watch-through rule | `connection.tsx:426` | Expandable on the Boost row; Help |
| External share rule | Share sheet `content.tsx:370-374`; toast `content.tsx:354` | One line in the Share sheet; Help |
| How My Split works: intro, 7 expandables, "The words on this page" | `split.tsx:419-544`, `onboarding.tsx:96-129` | Help: "How rewards work" (one article: points, score, qualifying, locked and unlocked, monthly rewards, creator share, simulated) |
| Creator goals (Rules §6) | `progression.tsx` goal panels, `guide.tsx:75` | Help: "Creator share and creator goals" |
| Rewards pool split (you, pool, Splitpost) | `split.tsx:587`, `insights.tsx:649` | Help: "How rewards work" |
| Referral steps and limits | `connection.tsx:506-507`, `split.tsx:880, 905` | Expandable "How invites earn" in Invite friends; Help |
| Insights view, connection and reach definitions | `postInsights.tsx:18`, `insights.tsx:397-408, 562` | Info buttons on the tiles; Help: "Reading your insights" |
| "Nothing is ranked or hidden", "Never ranked by your Connection Score", "Nobody is added for you" | `onboarding.tsx:152`, `discover.tsx:39`, `pages.tsx:288`, `guide.tsx:46` | Tour stop 1; Help: "How Home and Discover work" |
| Clique explanations (first-use tip, subtitles) | `relationships.tsx:63-68` | One subtitle (F17); tour stop 3 |
| Catch up ordering | `pages.tsx:493` | Help |
| Public preview rules (long paragraph) | `content.tsx:708-711` | Keep on the Settings screen, behind "What visitors see" expandable. **SIGN-OFF** (privacy) |
| Likes, following, ad views earn nothing | `splitNarrative.tsx:608`, `split.tsx:422` | Boost limits line; Help |

---

## 4. Open questions for the founder

| # | Question | Recommendation |
|---|---|---|
| Q1 | Rename the profile tab "Shared" to "Reposts"? | **Yes.** It lists reposts only; external shares never appear there. Keep "Only you can see this" until the notice update. |
| Q2 | "Pilot" or "early access" in member UI? Rules 1.1 says "early access"; the app and sign-up disclosures say "pilot". | Use **"early access"** in member UI to match the Rules. Leave public disclosures as they are until counsel reviews. |
| Q3 | Keep "fan rewards pool" (Rules 1.1 §5) or say "rewards pool"? | Say **"rewards pool"** in the UI and align Rules 1.2. Needs counsel, since it renames a Rules term. |
| Q4 | Influencer (level 4) starts at 2,500, the same as the qualification target. Keep, or explain? | Keep, and add one line under Levels: "Reaching Influencer isn't qualifying: that needs a review." (S40) |
| Q5 | Drop "as a supporter" from the score chip? Creators also qualify separately by goals. | **Yes.** The chip tracks the 2,500 target only; creator goals live in Help. |
| Q6 | Remove the "Actual" tag in Insights? | **Yes.** Every Insights figure is measured; "Actual" reads as "actual earnings". Keep "Simulated" and "Non-binding". |
| Q7 | Approve moving "How My Split works" (material reward conditions) to Help, one tap from My Split? | **Yes**, with counsel sign-off. My Split keeps the disclosure line and a visible "How rewards work" link. |
| Q8 | Approve the shortened or moved lines marked SIGN-OFF: reward conditions H5, H9 to H12, P3, P9, P11, I31, S11, S12, S15, S20, S23, S33 to S35, S42, S43, S45 to S48, S50, O12, O22, G3; privacy P13, I4, I5? | Approve as a set after counsel review. Every condition is kept; only the wording is shorter or one tap away. |

---

## 5. Counts

* Register rows (section 2): **220** (215 numbered rows plus 5 legacy
  retirements G1 to G5). Of these, 23 confirm text stays unchanged.
* **Material changes proposed: 197 rows**, plus **7 new feature copy
  blocks** (N1 to N7).
* **Retired wordings: 85**, across the canonical terms in section 1.
* **Explanations moved** out of main screens: **15** (section 3).
* Rows needing founder and counsel sign-off: **30** (Q8).

## 6. Not changed, approved copy (observations only)

* `src/public/landing/**`: website brand messaging. Approved; not reviewed
  for rewriting. Observation: it uses "pilot" and "fans" in places; if Q2 or
  Q3 are decided, the website stays as approved until the founder asks.
* `src/public/JoinPage.tsx:66, 100`: founder-approved introduction and pilot
  disclosures, verbatim.
* `src/app/welcome.tsx:24-48`: the five welcome cards, the founder's words.
  Observation: card 4 says "eligible activities", consistent with the
  vocabulary; no change.
* Policy documents (`docs/policies/interim-1.0/*`) and their in-app
  rendering: legal text, not in scope.
* Ads disclosures (`ads.tsx:118-182`: "Sponsored", "Why this ad", "Not
  relevant", "Hide this ad", "Report ad"): already short and required.

---

## 7. Appendix: routine fixes (no approval needed)

* `connection.tsx:439` "Ways to Earn": title case; becomes "Earn more".
* `pages.tsx:1164` "Tap the bookmark on any post to keep it here." The
  button is labelled "Save": "Tap Save on any post to keep it here."
* `feedback.tsx:239` "Thanks for sharing! Your feedback has been received."
  → "Thanks. We got it."
* `feedback.tsx:50` placeholder mentions "Catch up" by name; fine, keep.
* `AccountPage.tsx:42` "recognise": use "recognize" (en-CA app uses -ize
  elsewhere).
* `governance.tsx:149` "They aren't told." fine; keep.
* `MemberArea.tsx:82` "refresh this page in a moment" → "Refresh in a
  moment."
* `split.tsx:276` and `splitNarrative.tsx:393` say the same disclosure two
  ways ("during the pilot", "during early access"); one wording after Q2.
* `insights.tsx:130` and `insights.tsx:557` "Active Supporters" capitalised;
  lower case "active supporters".
* `connection.tsx:296` and `recognition.tsx:25` "Comment"/"Thoughtful
  comment" labels: align to "Comment" (card) and "Meaningful comment"
  (history).
* `profileDetails.tsx:607` "Shares 2 of your interests" uses "shares" in
  another sense; "2 interests in common" avoids a clash with Share.
* Operator screens leak member terms: `control.tsx:597` option value `fan`
  labelled "Member"; `control.tsx:716` "Fans"; `split.tsx:690` "Fan rewards
  pool". Founder only; align after Q3.
* `tour.tsx:89` and `shell.tsx:133` repeat the 24 hour Clique wait with
  different phrasing; use the N5 stop 6 line in both.
* `shell.tsx:151-152` desktop "How points work" card: same line as N4 rows.
