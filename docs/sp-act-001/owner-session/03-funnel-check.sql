-- SP-ACT-001 owner session, step 3b: read only. Confirms the registration_funnel switch is on, with its audited event.
-- Expected: enabled true; last_event enabled true with your reason; versions_match true (the notice that discloses it is required).
select s.enabled,
       s.updated_by,
       s.updated_at,
       (select pg_catalog.jsonb_build_object('enabled', e.enabled, 'reason', e.reason, 'at', e.changed_at)
        from ops.feature_switch_events e where e.feature = 'registration_funnel' order by e.id desc limit 1) as last_event,
       ops.required_policies() = '{"terms":"1.1-interim","privacy":"1.3-interim","standards":"1.0-interim","rewards":"1.4-interim"}'::jsonb as versions_match
from ops.feature_switches s
where s.feature = 'registration_funnel';
