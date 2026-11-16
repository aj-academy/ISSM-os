-- Email #321 RULES_ISOLATION=DISABLE_NON_TEST
-- Disable all currently enabled EMAIL automation rules before Production deploy.
-- Controlled tests / rule re-enable require separate operator approval.

update public.admission_automation_rules
set enabled = false,
    updated_at = now()
where channel = 'EMAIL'
  and enabled = true;
