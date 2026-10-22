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

## Rollback

The rollback SQL is in the migration header. Run it only after the application build no longer writes those columns. Cancelled jobs stay cancelled. Provider-accepted mail cannot be recalled.

## Not in this release

Do not send a live Auth invitation, application email, or WhatsApp message as part of the migration. Auth SMTP and application SMTP are separate.
