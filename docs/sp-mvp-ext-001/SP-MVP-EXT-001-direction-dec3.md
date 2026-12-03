# SP-MVP-EXT-001 — Consolidated Founder Direction and Implementation Authorization

The integration progress is encouraging. Continue operating under the existing delegated implementation authority.

I have completed a strategic review of the Human Needs Matrix, member-facing positioning and proposed loyalty model. Incorporate the following directions into the revised MVP.

## 1. Strategic positioning and member-facing experience

We need to distinguish between the intelligence that powers Splitpost and the experience we present to members.

Splitpost is an intentional social media platform, not a coaching, personal development or self-improvement platform.

Our underlying intelligence should understand people's interests, needs, aspirations and desired outcomes. However, members should experience this naturally through relevant content, meaningful connections and rewarding participation.

Introduce three additional product design principles:

**Invisible Intelligence:** The sophistication of the intelligence engine must not translate into complexity or coaching-oriented language in the member experience.

**Familiar Rewards:** The earning, accumulation, progression and eventual redemption experience should mirror the familiar mental models of established loyalty programs such as Scene+, PC Optimum and Starbucks Rewards.

**Predictable Earning:** Genuine members should not ordinarily stop earning points simply because they have been particularly active. Safeguards should primarily target illegitimate activity rather than legitimate participation.

Retain the existing signature brand promise:

**Don't just post. Get your split.**

Explore the following complementary member-facing value proposition:

- Discover what matters.
- Stay connected.
- Get rewarded.

Retain the approved Cobalt Signature design direction.

### Terminology revisions

Use stronger, simpler and more subtle language throughout the application.

| Avoid | Preferred direction |
|---|---|
| Who do you want to become? | What matters to you? |
| What areas of life do you want to improve? | Make Splitpost yours. |
| What are your personal goals? | What would you like to see more of? |
| What problems do you want to solve? | What are you interested in right now? |
| What value do you intend to contribute? | What do you love to share? |
| Personal growth journey | Your Splitpost experience |
| Loyalty multiplier | Points boost |
| Qualified consumption | Eligible posts |
| Loyalty tier | Boost status |
| Ledger | Points activity |
| Membership cooldown | Next available Clique slot |

These are preferred wording directions. Use judgment to make the language natural within each screen.

Do not remove underlying intelligence capabilities simply because we are simplifying the terminology.

## 2. D01 — Human Needs Matrix

The eight life dimensions and relational architecture are approved in principle.

The existing catalogue requires refinement before it becomes our final taxonomy baseline.

Retain:

- Life dimensions and domains.
- Goals and aspirations.
- Core problems.
- Desired outcomes.
- Transferable capabilities.
- Content topics.
- Many-to-many relationships.
- Stable identifiers and versioning.

Do not remove the capability layer to simplify implementation. Transferable capabilities such as leadership, communication, discipline and decision-making are fundamental to connecting relevant content across multiple areas of life.

### Required catalogue improvements

Review the existing machine-readable catalogue and expand or refine its coverage in the following areas without creating unnecessary duplicate nodes.

**Relationships:** Marriage preparation, trust, intimacy, relationship expectations, dating, singleness, parenting stages, blended families, caregiving and family relationships.

**Money:** Financial literacy, investing education, wealth building, financial planning, retirement preparation, sustainable income and financial independence.

**Career and work:** Entrepreneurship, business development, professional development, leadership, workplace effectiveness, project management, problem-solving and career transitions.

**Health and wellbeing:** Everyday healthy living, physical capability, mobility, fitness, nutrition, sleep and appropriate health literacy. Emotional wellbeing and clinical topics remain subject to approved safety boundaries.

**Purpose and faith:** Identity, gifts, purpose, calling, spiritual development, discernment, wisdom and purposeful living.

**Personal growth:** Character, self-awareness, mindset, resilience, critical thinking, decision-making, discipline, productivity and education.

**Lifestyle and fun:** Entertainment, culture, sports, recreation, creativity, travel, personal expression, home and everyday life.

**Community:** Social connection, mentoring, belonging, cultural communities, community leadership, service and social impact.

These are coverage requirements, not instructions to create a separate taxonomy node for every example.

### Distinguish aspirations from problems

Introduce four internal intention types:

- Overcome: address a challenge.
- Improve: strengthen an existing area.
- Achieve: reach a desired milestone.
- Explore: discover an interest or possibility.

Selecting an aspiration must never be interpreted as evidence that a member has an underlying personal problem.

For example, selecting career advancement does not mean the member is experiencing career stagnation.

These intention types should not create additional mandatory registration questions.

### Complete the problem-to-topic mapping

The currently empty problem-to-topic mapping is a material gap.

The Human Needs Matrix must support meaningful relationships between:

Member aspiration → desired outcome → relevant capabilities → content topics → relevant creators and posts.

Problems should provide an additional optional route into this mapping, not a mandatory assumption about the member.

Prepare initial mappings using the controlled taxonomy. Claude may propose ordinary mappings under delegated authority. High-sensitivity mappings require designated human review before activation.

Include coverage, orphan-node, duplicate-mapping and contextual-relevance tests.

A shared capability alone must not automatically make unrelated content relevant.

## 3. D02, RG1 and RG2 — Registration and preferences

Approve the unified member identity and conditional onboarding approach.

Members must not be permanently classified as creators or consumers.

Use a short, optional, multi-select introduction covering:

- Learn and explore.
- Connect with people.
- Create and share.

Refine the wording if a more natural alternative fits the design.

Use progressive profiling. Initial registration should establish the first meaningful connection rather than collect every possible detail.

The target remains an initial onboarding experience of under two minutes, subject to actual usability testing.

Members should be able to select multiple interests, topics and aspirations.

Remove the arbitrary low limits of five consumer interests and three creator subjects. Use reasonable technical safeguards where necessary, but do not unnecessarily restrict legitimate interests.

Retain up to three optional current priorities. These influence relevance without excluding other interests.

Creator onboarding should establish:

- What the member enjoys sharing.
- The subjects they intend to post about.
- Their intended content purposes.
- Optional specialties.

Creator background, experience, qualifications, perspectives and intended audience outcomes can be completed progressively.

Ordinary social, recreational and everyday-life content must remain fully supported.

Do not make members select a personal problem or development goal before they can use Splitpost.

## 4. Universal Content Taxonomy and classification

Retain the separation between content subjects, purposes, perspectives, problems, outcomes, capabilities and commercial attributes.

Content must not be forced into a personal development category.

Retain support for content that educates, equips, inspires, expresses, connects and entertains. Assess whether asking questions, celebrating and informing require additional purposes or can be covered by the existing categories.

### Outcomes and capabilities

Use taxonomy-derived outcomes and capabilities as initial candidate mappings.

However, a topic alone must not be treated as proof that a post addresses every associated outcome or capability.

Assess a hybrid approach in which the classifier identifies contextually supported outcomes and capabilities from the controlled taxonomy.

Compare direct classification against derived mappings during evaluation.

Only activate the approach that demonstrates sufficient precision.

Do not infer sensitive personal characteristics, qualifications or problems about the author or audience.

### Creator corrections

Approve the direction of a replacement proposal workflow in addition to label removal.

Creators should be able to propose corrections using existing controlled taxonomy labels.

Proposed replacements should not automatically become verified AI classifications.

Include rate limits, audit history, review controls and safeguards against classification gaming.

Creators may propose that their content addresses a particular problem, but this must remain a statement about the content, not an inference about any individual.

No classification correction may generate points, change financial eligibility or influence advertising.

### Short content and media

Do not send one-word or clearly uninformative posts to the AI provider.

Use a meaningful-content eligibility check rather than relying exclusively on a rigid word count. Test short but meaningful captions, ordinary social posts, links, emojis and empty content.

Prepare extensible interfaces for transcripts and future image and video analysis now, where this is low-cost and does not create unnecessary dependencies.

Actual media processing remains inactive until its cost, privacy implications, accuracy and MVP value are assessed.

Do not introduce external media processing or additional paid services without authorization.

## 5. Creator intelligence and privacy

Retain the three distinct intelligence sources:

1. Declared creator intelligence.
2. Observed content intelligence.
3. Audience impact intelligence.

Observed intelligence must never overwrite declared information.

### P16 and P17

Retain private-by-default storage until member-facing visibility controls are implemented.

Creators should be able to explicitly display their declared subjects and content purposes on their profiles.

Background information and intended outcomes remain private unless the relevant disclosure is expressly authorized.

Intent selections remain private.

Standardize the optional background description to 200 characters, unless an existing implementation constraint justifies retaining 280. Document the final choice.

### P18

Approve explicit opt-in before an observed creator summary is used as a creator-level recommendation signal or displayed publicly.

The creator should be able to review the summary and withdraw permission.

This does not prevent separately authorized classification and discovery of individual public posts.

### Sensitive topics

Distinguish public content classification from sensitive personal profiling.

A creator publishing content about marriage, health, finances or faith does not establish that the creator personally experiences any related problem or possesses a particular sensitive characteristic.

Creators may review appropriate content-level labels attached to their own posts.

Do not expose sensitive inferred personal attributes to the creator, other members, advertisers or administrators as established facts.

Use the most protective applicable privacy rule where classifications overlap.

### P1 and P2

Approve the proposed conservative pilot boundaries and express consent approach for sensitive preferences, subject to the privacy assessment and legal review.

Keep private preferences separate from commercial targeting.

Support optional member-described interests or aspirations as a future-compatible capability. Assess a privacy-preserving implementation before introducing free-text processing.

Do not send private member descriptions through the public post-classification worker.

## 6. FR-01 — Intentional discovery

Proceed with Stream D implementation using the approved strategic direction.

Discovery should combine:

- Declared interests and aspirations.
- Optional priorities.
- Relevant content topics and capabilities.
- Declared creator subjects.
- Consented observed creator intelligence.
- Optional member-selected perspectives.
- Freshness, exploration, diversity and fair creator exposure.

Do not use private sensitive information for advertising.

Do not use popularity, points balances, creator earnings or financial rewards as relevance shortcuts.

Behavioural personalization should remain optional and controllable by the member.

Keep Home relationship-based and preserve the approved chronological distribution and repost deduplication behavior.

Implement Discover behind the existing inactive switches.

Provide the exact proposed ranking logic, signal precedence, fallback behavior and explanation model for review before activation.

Do not block development of the ranking framework while these parameters are being evaluated.

## 7. L1 and L2 — Revised loyalty and rewards strategy

This section supersedes the previous recommendation to adopt Configuration C as the preferred loyalty structure.

I want us to reconsider the use of routine earning caps.

Our objective is to mirror the simplicity, familiarity and predictability of established loyalty programs.

When members participate in a traditional loyalty program, they generally expect to earn points whenever they complete an eligible transaction. They do not ordinarily expect to stop earning simply because they have already participated several times that week.

Splitpost should aspire to the same predictable earning experience.

However, we recognize that traditional loyalty programs are generally funded by commercial transactions, whereas consuming social media content does not necessarily generate revenue.

We must therefore design a model that delivers familiar earning experiences while remaining economically sustainable and resistant to abuse.

### 7.1. Distinguish legitimate earning from repeatable earning

The proposed strategic direction is:

**Every eligible new post from a member's Clique should represent an opportunity to earn points.**

If a creator publishes ten legitimate new posts and a member meaningfully consumes all ten, the preferred model should allow that member to earn base points for all ten.

Do not impose an arbitrary three-post weekly earning limit merely because the member has already earned points from that creator.

However, unlimited legitimate earning does not mean unlimited repeatable earning.

The following principles apply:

| Activity | Preferred treatment |
|---|---|
| Meaningfully consume a new eligible Clique post | Earn base points |
| Consume another eligible new post | Earn base points |
| Consume the tenth or twentieth eligible new post | Continue earning base points |
| Like, comment, save or repost an already rewarded post | No additional base consumption award |
| Repeatedly open the same post | No duplicate award |
| Consume one's own content | No points |
| Automated or fraudulent consumption | No points |
| Consistently engage with a Clique creator | Progress toward additional loyalty benefits |

The preferred earning unit is one qualified member-to-canonical-post interaction.

Meaningful consumption may be demonstrated through appropriate format-specific signals. It must not require a member to publicly comment, like or share content.

Quiet but loyal consumers must be recognized.

Assess whether authentic advocacy or verified referrals warrant separately funded reward opportunities, but do not introduce additional repeatable earning actions without approval.

### 7.2. Separate base earning from loyalty benefits

Evaluate a two-component rewards model:

**Base points:** Predictable points earned for every eligible new Clique post.

**Loyalty benefits:** Additional points, bonuses or earning boosts unlocked through consistent engagement with a particular creator.

Both components must use the same Connection Points currency.

Do not introduce a second currency or unnecessarily complicated progression system.

My preferred direction is uncapped legitimate base earning with clearly defined limits on additional loyalty bonuses where economically necessary.

For example, using illustrative values only:

- A member earns four base points for every eligible new post.
- Consistent engagement unlocks a 2× boost.
- The boost may apply to a defined number of eligible posts.
- Once the bonus allocation is exhausted, regular base earning continues.

Under this example, a member who consumes ten eligible posts and receives a bonus on the first three would earn 52 points rather than stopping at 24 points after three posts.

These values are examples for evaluating the structure, not approved economic parameters.

Also evaluate whether a periodic consistency bonus would be simpler and more effective than limiting boosted posts.

### 7.3. Compare four alternative earning structures

Extend the existing simulations to compare the following alternatives:

| Model | Base earning | Bonus earning |
|---|---|---|
| Alternative A | Uncapped | Uncapped |
| Alternative B — preferred direction | Uncapped | Capped or budgeted |
| Alternative C | Uncapped | Diminishing bonus rates |
| Alternative D | Capped | Capped, corresponding to the existing Configuration C |

Use distinct identifiers to avoid confusion with the existing simulation configurations.

Retain the current Configuration C as a comparison baseline, not the approved final structure.

Evaluate each alternative against:

- Member comprehension.
- Predictability of earning.
- Perceived fairness.
- Repeat visits and retention.
- Consistent creator-member relationships.
- Fairness across creator publishing frequencies.
- Farming resistance.
- Coordinated creator-member abuse.
- Points issuance concentration.
- Operational costs.
- Future economic sustainability.
- Potential unintended incentives.

Do not optimize exclusively for minimizing points issuance or abuse.

A system that prevents abuse by unnecessarily restricting genuine members may fail the underlying product objective.

### 7.4. Target abuse rather than legitimate participation

Explore safeguards that determine whether activity deserves points instead of relying primarily on limits on how much genuine members can earn.

Retain or assess:

- Maximum 25 Clique creators.
- Relationship-specific loyalty recognition.
- Clique replacement safeguards.
- One reward per member and canonical post.
- Server-confirmed meaningful consumption.
- New-content eligibility.
- Duplicate and near-duplicate content detection.
- Protection against artificially fragmented content.
- Account integrity controls.
- Automated activity detection.
- Coordinated farming and collusion monitoring.
- Technical rate limits.
- Auditable reward issuance and reversals.
- Review-only integrity signals.
- Economic monitoring and emergency controls.

Assess the existing 14-day replacement cooldown rather than treating its duration as finalized.

Members must always be able to remove creators for safety or personal preference.

Loyalty status must not transfer to unrelated creators.

Avoid automatically penalizing a member simply because they consume a high volume of legitimate content.

Where integrity checks require an award to be held for review, communicate the pending status accurately.

Do not rely on AI content classification as a financial eligibility mechanism.

### 7.5. Address creator publishing frequency

Uncapped base earning introduces a potential incentive for members to select creators who publish frequently rather than creators whose content genuinely matters to them.

This is a material design risk.

Simulate the behavior of:

- A creator publishing once per week.
- A creator publishing three times per week.
- A creator publishing daily.
- A creator publishing multiple times per day.
- A creator publishing repetitive low-effort content.
- A creator coordinating with members to generate points.

Determine whether the preferred model unintentionally encourages members to replace valuable low-frequency creators with high-frequency creators.

Explore solutions that reward relationship consistency without unnecessarily penalizing legitimate publishing frequency.

Do not introduce arbitrary content-quality judgments or reward restrictions without evaluating their fairness, explainability and susceptibility to manipulation.

### 7.6. Refine the consistency model

Consistency should primarily measure whether members maintain meaningful relationships with the creators they have chosen.

It should not reward:

- Excessive time spent on Splitpost.
- Compulsive daily streaks.
- Repeatedly opening the same content.
- Unnecessary commenting or sharing.
- Artificially increasing the number of posts consumed.

Assess whether waiting four credited weeks before the first loyalty benefit is too long.

Explore an earlier introductory benefit while preserving more meaningful rewards for sustained loyalty.

Account for creator publishing cadence, reasonable member inactivity, holidays and creators who temporarily stop publishing.

Members should not lose progress simply because their favourite creator has not published anything new.

Retain configurable grace periods and fair recovery mechanisms.

### 7.7. Economic sustainability and emergency controls

Uncapped base earning is a preferred product direction for evaluation, not authorization for unlimited financial liability.

Retain configurable aggregate, per-creator and other emergency earning controls for operational and economic protection.

These controls should not necessarily be routine restrictions on genuine members.

Compare normal operation with emergency-control scenarios.

Model:

- Expected points issuance per active member.
- Expected points issuance per creator.
- Distribution across genuine, high-activity and abusive accounts.
- Total platform-wide issuance.
- Concentration among the highest-earning members.
- Potential future redemption costs.
- Available funding under different revenue scenarios.
- Funding shortfalls.
- The effect of dynamic point valuation.
- The impact of future marketplace redemption.
- The risk of legitimate members experiencing reduced reward value because of excessive issuance elsewhere.

Use multiple platform sizes and participation assumptions.

Distinguish simulated points from actual financial liabilities.

Do not assume that consuming a post generates advertising revenue.

Do not assume future commercial partners will fund rewards.

If uncapped legitimate base earning cannot be made economically sustainable, present the evidence and alternatives before recommending a different structure.

### 7.8. Member-facing rewards experience

The basic earning experience should be understandable through three instructions:

**Choose your favourites.** Add the creators you love to your Clique.

**Collect points.** Earn points when you enjoy eligible new content from your Clique.

**Unlock more.** Stay connected to unlock additional points benefits.

Members should not need to calculate weekly coverage ratios, loyalty credits, decay formulas or backend eligibility conditions.

Show them:

- Whether a post is eligible for points.
- Their current points boost or bonus status.
- Points earned immediately after qualification.
- Their progress toward the next loyalty benefit.
- Their accumulated points.
- Their points activity history.
- Any applicable bonus limits.
- Why an otherwise legitimate activity did not earn points.

If a loyalty bonus has been exhausted but base earning remains available, communicate that clearly.

Do not make members believe that they have stopped earning altogether.

Do not hide material eligibility restrictions.

### 7.9. Rewards interface

Update the existing previews to align with the simplified loyalty model.

My Split should resemble a familiar loyalty account, with:

- A prominent points balance.
- Recent earnings.
- Active loyalty benefits.
- Progress toward additional benefits.
- Points activity.
- Clear information about current and future rewards availability.

Creator profiles should display the member's relevant boost and progress without unnecessary complexity.

Use subtle, branded, immediate server-confirmed points feedback.

Where appropriate, distinguish base points from bonus points in the earning confirmation.

Avoid distracting animations, aggressive streak mechanics or features that encourage compulsive consumption.

Resolve the inconsistency between the existing three-tier previews and the two-tier recommendation.

Reassess whether the existing six member levels duplicate the new relationship-specific loyalty experience.

Prefer one coherent member-facing progression experience over multiple competing systems.

### 7.10. Simulation and acceptance scenarios

Include at least the following scenarios:

1. A genuine member consuming every new post from a favourite creator.
2. A quiet member who consumes content without publicly interacting.
3. A highly active but legitimate member.
4. A member following several low-frequency creators.
5. A member following high-frequency creators.
6. A member returning after a reasonable absence.
7. A member repeatedly replacing Clique creators.
8. An account repeatedly opening the same posts.
9. A creator publishing repetitive content to generate rewards.
10. Coordinated creator-member farming.
11. Multiple fake accounts attempting to generate points.
12. A member reaching a bonus limit while continuing to earn base points.

For each scenario, show:

- Base points earned.
- Bonus points earned.
- Total points.
- Loyalty progression.
- Any integrity intervention.
- The member-facing explanation.
- Economic implications.

The revised model should demonstrate that genuine consistent members receive meaningful benefits without allowing high-volume abusive accounts to dominate issuance.

### 7.11. Usability acceptance criteria

After a brief introduction, a new member should be able to explain:

- How they earn points.
- How they earn additional points.
- Whether they can continue earning regular points after exhausting a bonus.
- Where they see their balance.
- Why an activity might not earn points.
- What their points can currently be used for.

Validate this with actual testers rather than relying exclusively on automated tests.

### 7.12. Implementation authorization

Continue implementing the configurable loyalty engine, server qualification, canonical-post deduplication, immediate points feedback, ledger integrity and reusable safeguards.

Do not block these foundations while the alternative earning structures are evaluated.

Ensure the engine can independently configure base earning, bonus earning, relationship progression, ordinary limits and emergency controls.

Do not hard-code illustrative values.

The preferred uncapped-base model requires simulation and controlled validation before final approval.

No existing Production reward controls are authorized for removal or activation by this direction.

## 8. D05 and D06 — Economic boundaries

Approve no points for AI-classified, goal-aligned content outside the Clique under the current MVP model.

Do not make AI classification a financial eligibility mechanism.

Preserve legacy gam2-v1 points and ledger history without conversion, reset or retrospective repricing.

Do not publish the superseded gam2-v2 and Rules 1.2 drafts.

Reassess the 2,500-point qualification threshold and existing progression levels against the revised loyalty strategy.

Maintain the approved 40:20:40 revenue split as the existing economic baseline.

Keep the unified economy off during the controlled MVP.

Marketplace redemption remains part of the future product vision.

Design the points architecture to accommodate it without double funding or double spending.

Do not promise redemption values, commercial partnerships or monetary benefits that have not been established.

Clearly communicate that pilot points are simulated, have no current monetary value and are not redeemable.

## 9. D03 and P3 — AI provider

Continue using the stand-in provider for integration and local testing.

Prepare the real-provider integration behind inactive switches.

Before I authorize real AI processing, provide the consolidated D03 package covering:

- Provider and exact model availability.
- Evaluation methodology and representative test dataset.
- Classification accuracy by facet and sensitivity.
- Confidence thresholds.
- Data retention and training terms in writing.
- Data processing agreement and relevant transfer considerations.
- Spending controls and projected operating costs.
- Failure handling and provider substitution.
- Evaluation acceptance criteria.

The proposed budget and thresholds are provisional.

Do not activate paid processing or transmit real member content until the provider terms and expenditure are authorized.

## 10. Integration and staging

The reported integration results are accepted as evidence of technical progress, not final founder acceptance.

Ratify the low-risk integration corrections in DD-21 in principle, subject to consistency with the directions above.

Retain all six new database changes as a coordinated held-back release, subject to the integrated migration and dependency plan.

Continue validating migration ordering and ensure the revised guard cannot permit a dependent migration to bypass a held prerequisite.

Provide the exact staging deployment workflow, branch, commit, required inputs, approval gate and expected result.

Do not require multiple founder approvals where one appropriately controlled authorization is sufficient.

Complete as much independent preparation and testing as possible before presenting the staging action.

Production remains unchanged:

- Rewards paused.
- Unified economy off.
- Real AI processing off.
- Advertising off.
- Cover uploads off.
- External registration closed.
- New database changes held.
- New feature switches inactive.

## 11. D08 — Revised delivery baseline

Use the proposed February 1, 2027 external pilot scenario as a provisional planning target, with an internal trial beginning around January 11.

Reassess these dates against actual implementation progress, revised loyalty testing, privacy requirements and the integrated critical path.

Do not treat the dates as a commitment to launch incomplete or unaccepted functionality.

Continue parallel implementation wherever dependencies permit.

Identify whether the revised loyalty strategy changes the critical path and whether the additional simulation work can be completed without extending the schedule.

## 12. Required deliverables and next actions

Update the programme documentation, requirements, decision register and implementation plan to incorporate these directions.

Specifically provide:

1. Human Needs Matrix v0.2, including a concise change register.
2. Completed initial problem, outcome, capability and topic mappings.
3. Revised Universal Content Taxonomy with remaining classification decisions.
4. Simplified consumer and creator onboarding previews.
5. Revised loyalty simulation comparing all four alternative earning structures.
6. A recommended loyalty model supported by behavioral, integrity and economic evidence.
7. An assessment of the impact of uncapped base earning on creator publishing incentives and future reward funding.
8. Updated My Split, creator profile and points-feedback previews.
9. Stream D implementation progress and exact proposed ranking framework.
10. Consolidated D03 provider authorization package.
11. Staging deployment readiness and exact founder action.
12. Updated critical path, outstanding decisions and provisional pilot schedule.

Continue under delegated implementation authority.

Do not stop all development to wait for every outstanding strategic decision.

Isolate unresolved parameters behind configuration and inactive switches, and continue building approved foundations.

Consolidate genuine founder decisions rather than presenting repetitive approval requests.

Record decisions made under delegated authority, including their rationale, reversibility and supporting evidence.

The guiding principles for the revised Splitpost MVP are:

**Sophisticated intelligence underneath. A simple, familiar and rewarding social experience on the surface.**

**Reward genuine connections, not excessive activity. Target abuse, not legitimate participation.**

**Make earning predictable, loyalty meaningful and rewards sustainable.**