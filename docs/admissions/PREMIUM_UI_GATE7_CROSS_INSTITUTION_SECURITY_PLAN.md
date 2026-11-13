# Gate 7 — Cross-institution security test plan

**QA DB state:** single institution ISSM `6131c818-b55b-4ca1-9c48-0d885c32bc8d`.  
**No institutions/users/memberships created in this gate.**

## RLS / membership mechanisms reviewed (source)

Core pattern across Admissions tables:

- `institution_id = public.current_app_user_institution_id()`
- Staff capability helpers (`is_admissions_leads_reader/writer`, lead-ops manager checks)
- FORCE RLS on CRM tables; authenticated grants without broad DELETE
- Session institution comes from app user context, not client-supplied institution claims

Evidence locations (migrations): `admission_leads`, `admission_crm_tasks`, `admission_lead_followups`, `admission_applications`, `admission_lead_sources` policies.

## Preferred approach: disposable isolated database

Reproduce the **same migration set** on a disposable Supabase project (or local Postgres with RLS) seeded only with synthetic Institution A / B data.

| Item | Spec |
|------|------|
| Institutions | A + B (synthetic names/codes) |
| Users | Manager-A, Counsellor-A, Manager-B (no Production identities) |
| Memberships | Matching staff roles on A or B only |
| Data | 2 leads/apps/tasks/follow-ups per institution; one cross-attempt forged ID |
| Env | Dedicated anon/service keys; never Production `ulfpefapjpglqrqbmgxp` |
| Teardown | Drop project / wipe schema after evidence |

### Positive tests (same institution)

Lead Desk, Lead Profile contacts, applications, CRM tasks, follow-ups, reports, assignments, Source Intelligence — actor sees only own institution rows.

### Negative tests (cross institution)

| Attack | Expect |
|--------|--------|
| Select lead/app/task/follow-up by B id while session is A | empty / NOT_FOUND / RLS deny |
| Direct URL `/admissions/leads/{B-id}` | no PII; forbidden/empty |
| Forge `institution_id=B` in insert/update | WITH CHECK fail |
| Assign A lead to B user | FORBIDDEN / validation |
| Switch institution without membership | refused |
| Report query with foreign institution claim | scoped to session institution |
| Service-role / anon misuse | not available in browser path |

Hiding nav links is **not** sufficient — assert API/PostgREST responses.

## Fallback: shared QA fixture (requires separate approval)

If disposable DB is unavailable, owner may approve **minimal** shared-QA Institution B:

- Create Institution B + one `COUNSELLOR` or `ADMISSIONS_MANAGER` membership + synthetic `GATE7_XINST_` rows only
- No Production compatibility bypass; no broad grants; cleanup script required

**ADDITIONAL_APPROVAL_REQUIRED: YES** before any shared-QA institution create.

## Gate 7 execution status

| Item | Status |
|------|--------|
| RLS policy review | DONE (read-only) |
| Isolated DB provisioned | NOT DONE |
| Cross-institution tests executed | NOT EXECUTED |
| Shared QA Institution B | NOT CREATED |
