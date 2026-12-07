-- SP-ACT-001 owner session, step 2c: require the published texts (docs/sp-act-001/policy-drafts/PUBLICATION-PLAN.md, step 2.4).
-- Run only after the publication deploy is live and /terms, /member-privacy and /rewards-rules show the new versions.
-- Arguments: actor, Terms, Privacy, Standards, Rewards, reason.
select ops.set_policy_requirements('founder', '1.1-interim', '1.3-interim', '1.0-interim', '1.4-interim',
                                   'SP-ACT-001: sample creators, registration steps, pilot disclosure');

-- Expected: versions_match true.
select ops.required_policies() as required_now,
       ops.required_policies() = '{"terms":"1.1-interim","privacy":"1.3-interim","standards":"1.0-interim","rewards":"1.4-interim"}'::jsonb as versions_match;
