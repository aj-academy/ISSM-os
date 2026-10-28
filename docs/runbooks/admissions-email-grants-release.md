# Admissions email grants release

Application code for staff communication grants is already on `main` and in the production deployment of `74dc7e8`. The database migration is a separate step and has not been approved for production.

## Order

1. Apply `supabase/migrations/20261024140000_admission_staff_communication_grants.sql` on an isolated DEV database.
2. Prove that database is not the production project `ulfpefapjpglqrqbmgxp` before the apply.
3. Run the RLS checks below with two institutions and a counsellor session.
4. After a separate production approval, apply that same file to production before relying on new student-record sends. The live app writes `created_by_user_id` and `manual_stage`. Until those columns exist, a new student-record send fails closed instead of emailing.
5. Do not deploy a second time unless a later commit changes the app. Do not roll back to a build from before the grants code while the columns exist, and do not drop the columns while this build is live.

## DEV checks

- Authenticated insert, update, and delete on `admission_staff_communication_overrides` are denied.
- A counsellor can select only their own institution rows.
- `admissions_apply_staff_communication_override` and `admissions_suppress_claimed_communication_job` are executable by `service_role` only.
- An admin grant for another staff user in the same institution succeeds. The same admin cannot change their own row. A staff user in another institution is not found.
- Revoking send cancels only that actor's pending manual `student-record:` jobs. An automation job stays pending.
- A claimed job that fails revalidation is cancelled and is not handed to SMTP. A job already marked sent is not recalled.

## Local DEV prerequisite

This workstation has the Supabase CLI through `npx supabase` (2.121.0) and does not have Docker, Podman, or a WSL distribution. `supabase start` cannot create an isolated database until a container runtime exists. A cloud DEV project is the other path. Its project ref must differ from `ulfpefapjpglqrqbmgxp`. Do not copy applicant rows, Auth identities, credentials, or secrets into it.

Before any test migration or write:

```powershell
node scripts/check-communication-test-target.mjs <dev-project-ref-or-url>
```

The command exits 1 for a missing target and for the production ref. There is no override. Point test SMTP at a local sink such as Mailpit (`EMAIL_PROVIDER=smtp`, host `127.0.0.1`, a non-production port). Do not use the college SMTP host for DEV.

## Production SQL checklist

Do not run this against production from the application repo scripts. The approved Session Pooler procedure is separate.

Preflight, read-only:

- Confirm the target ref is the intended database and is not confused with a DEV ref.
- Confirm `20261024140000_admission_staff_communication_grants.sql` is the file to apply and has not already been recorded in `supabase_migrations.schema_migrations`.
- Confirm `admission_staff_communication_overrides` is absent and `admission_communication_jobs` has no `created_by_user_id` or `manual_stage` yet.
- Count PENDING and PROCESSING rows in `admission_communication_jobs`. Pause or drain the communication worker before apply so a job is not claimed while the cancel and claim functions change. Leave the worker paused until postflight passes.
- Take a schema backup or point-in-time recovery marker. Do not copy applicant data into another project as part of this step.

Execution:

- Apply only `supabase/migrations/20261024140000_admission_staff_communication_grants.sql`.
- Do not send email, Auth invitations, or WhatsApp.

Postflight:

- Table `admission_staff_communication_overrides` exists, RLS is forced, and `anon` plus `authenticated` have no insert, update, or delete grant.
- `authenticated` has SELECT only. The policy allows a row in the session institution when the staff user is the caller or the caller is Lead Ops.
- `admissions_apply_staff_communication_override` and `admissions_suppress_claimed_communication_job` exist and EXECUTE is granted to `service_role` only.
- Jobs have `created_by_user_id` and `manual_stage`.
- Resume the worker only after those checks. New student-record sends can then store the actor. Jobs that stay null in `created_by_user_id` remain fail-closed and are not sent.

Recovery:

- If the apply fails mid-way, restore from the preflight backup or run the rollback SQL in the migration header, then resume the worker on the previous schema.
- Do not drop the new columns while production is still on the grants build. Do not roll the app back to a pre-grants build after the columns exist.
- Cancelled jobs stay cancelled. Mail already accepted by SMTP cannot be recalled.

## Rollback

The rollback SQL is in the migration header. Run it only after the application build no longer writes those columns. Cancelled jobs stay cancelled. Provider-accepted mail cannot be recalled.

## Not in this release

Do not send a live Auth invitation, application email, or WhatsApp message as part of the migration. Auth SMTP and application SMTP are separate.
