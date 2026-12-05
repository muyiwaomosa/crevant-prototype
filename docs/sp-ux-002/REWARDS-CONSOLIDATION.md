# Rewards consolidation: decision package (Dec 5, 2026)

One rewards model across legacy and Clique loyalty points, delivered in the
existing Wave 2 migration and frontend release (Option A). Nothing here is
implemented on Production, published or activated. The unified economy stays
off. Revenue split unchanged: content ads 40% creator, 20% fan pool, 40%
Splitpost; feed ads 100% Splitpost (`sim.split`, 20261205000000).

## 1. Decided Dec 5 (founder) and already being built

| # | Decision | Change |
|---|---|---|
| F1 | Clique base and bonus count toward the lifetime Connection Score | `sim.connection_score`, `sim.qualifying_score` add confirmed loyalty points; pending, rejected and reversed excluded; settlement never reduces the score |
| L | The six levels leave the member experience | Frontend only; `sim.connection_levels` and history kept |
| M | Moderation never reverses innocent members' confirmed points | Hide no longer reverses confirmed loyalty awards or fans' legacy points; hidden and deleted posts still can't qualify; fraud, duplication and ineligibility reversals unchanged and appealable. Ordinary deletion and account deletion already keep fan points (verified in code) |
| S | Safety removals | A block-backed removal is exempt with no limit while the block stays. Unblocking ends the exemption, and the slot cools from the original removal. A re-block within the window creates no new exemption. Report-only removals keep the limit. Blocking and reporting are never restricted |
| W | Wording | Early access platform; qualified viewing is an eligibility signal, not proof of attention, comprehension or impact |

## 2. Referral values (for approval; not implemented)

Today one approved referral writes two legacy entries: 20 recognition points
(score and balance, 2 a day) and 100 reward weight points (fan pool and
balance until settled, not score, 5 a day). Own-audience referrals write 20
(score only, 5 a day).

| Proposal | Value | Daily limit | Counts toward |
|---|---|---|---|
| Qualified referral, one award | **50 points** | 2 a day | balance, score and fan pool, like Clique points |
| Own-audience referral (a creator's own audience joining through the creator's link) | **20 points** | 5 a day | balance and score only, **not the fan pool** |

Why 50: an active member with 10 Clique creators earns roughly 200 to 300
points a week. A referral worth 50 is a meaningful thank you, about one
qualifying session, while enjoying content stays the main way to earn, so
recruiting never beats taking part (the Rules' "recruiting is never
required"). Over 100, two referrals a day would outweigh a full week of
consumption. Under 20, the review effort per referral exceeds the reward.

Why own-audience referrals differ: the creator is bringing their own
followers. The creator already shares in their audience's value through the 40%
creator share, so putting these points in the fan pool would let creators take
a share of fans' pool for their own following. They stay recognition only.

Historical entries keep their original eligibility: earlier 100 point entries
remain in the pool until settled, and 20 point entries stay recognition.

## 3. Simulated settlement rules (F2 principles approved; exact rules for approval)

1. **Period:** calendar month, Toronto time. **Cutoff:** 00:00 on the 1st of
   the next month.
2. **Eligible:** confirmed Clique base, Boost and Boost Plus points, and
   qualified referral points (section 2), confirmed before the cutoff, not held
   at the cutoff, not reversed. Older legacy content points keep their
   original eligibility (not in the pool).
3. **Confirmed time:** when the award was issued, or, for a held award, when a
   person released it.
4. **After the cutoff:** belongs to the next period. An award held at the cutoff
   and released later counts in the period of its release.
5. **Once only:** each award settles at most once (one settlement entry per
   award); a closed month can't be closed again. Closing late never pulls in
   points confirmed after the cutoff. (Today the close takes everything
   outstanding at close time; this is the one behaviour that changes.)
6. **Reversal after settlement:** the settled simulated amount stays on record;
   a simulated correction is applied in the member's next period through the
   existing `sim.allocation_corrections`. The score drops by the reversed
   points.
7. **Score:** settlement never reduces it.
8. **Balance (choose):** today settlement removes points from the displayed
   balance, as if spent. Recommended: since nothing is redeemed, settlement
   leaves the points balance untouched and simulated earnings are shown beside
   it. Alternative: keep today's behaviour.

## 4. Retiring supporter qualification (implications; for approval)

On member Production (unified economy off), supporters qualify through the
SP-PRG-001 journey goals (Clique engagement weeks, support weeks, shares,
verified contributions), with the founder's approval. Qualification only turns
a supporter's simulated fan pool allocations from Locked to Unlocked; nothing
is paid either way. The 2,500 point route exists only under the unified
economy.

Retiring it prospectively, for supporters only:

* Supporters' simulated allocations show as simulated earnings with no Locked
  or Unlocked state, and the supporter goals in My Split go.
* No new supporter qualification is recorded, and the founder's review queue
  drops supporters. Existing qualifications, decisions and history are kept
  untouched.
* Creator qualification and goals are unchanged.
* The unified economy's 2,500 point code stays as it is, inactive. Future real
  redemption eligibility is defined separately, later.
* Integrity is unaffected: each award still goes through holds and reviews.
  Nothing redeems, so no gate is lost.

## 5. Revised estimate (all in the one Wave 2 migration and frontend)

| Item | Hours |
|---|---|
| Steps A and B (in progress) | 20 to 26 |
| F1, moderation, safety, levels (sent to the build) | 10 to 12 |
| F2 settlement with cutoff (after approval) | 8 to 10 |
| Single referral award (after approval) | 4 to 5 |
| Supporter qualification retirement (after approval) | 5 to 6 |
| Rules and notice text | 2 |
| **Total** | **about 50 to 60 hours**, then one staging session and one Production plan and apply |

## 6. Effect on Wave 1

Material. Under Option A, Wave 1 activation now waits for: the Wave 2
migration applied to member Production (inactive), and counsel clearance of
the final texts. Realistic earliest Wave 1 activation: about 7 to 9 working
days after the section 2 to 4 approvals, with counsel in parallel. Counsel is
on the critical path either way. Option B (publish 1.2 as built now, 1.3 at
Wave 2) would remove the migration from Wave 1's path, at the cost of a second
acceptance round and of launching loyalty with the inconsistencies you
identified.
