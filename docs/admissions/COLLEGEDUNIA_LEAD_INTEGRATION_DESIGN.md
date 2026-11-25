# Collegedunia Lead Integration — Design Pack (Phase 2)

**Status:** Phase 5E QA verification passed (connection disabled after test). Partner contract still **PROPOSED**. QA migrations applied: `20261120140000` (source seed), `20261120141000` (programme-mapping SELECT), `20261120142000` (attribution SELECT/INSERT/UPDATE + duplicate-inbox SELECT/INSERT). Production not applied.  

**Branch:** `feature/collegedunia-lead-integration`  
**Base:** `origin/main` @ `4412f50e`  
**Worktree:** `D:/ISSM ADMISSION/ISSM-os-collegedunia`  
**Architecture:** Option C — dedicated authenticated partner endpoint reusing `processAdmissionLeadIntake`.

Partner contract acceptance: **NOT VERIFIED.** Collegedunia has not confirmed this proposed URL, headers, or response shape in-repo. Treat all endpoint details below as **ISSM-proposed** until partner sign-off.

---

## 1. Isolation

| Item | Value |
| --- | --- |
| Shared Cursor/Antigravity tree | `D:/ISSM ADMISSION/ISSM-os` (detached `bf425df8`) — **do not develop here** |
| Collegedunia worktree | `D:/ISSM ADMISSION/ISSM-os-collegedunia` |
| Branch | `feature/collegedunia-lead-integration` (tracks `origin/main` at creation) |
| Working tree | Clean at creation (no inherited untracked WhatsApp/tmp files) |

---

## 2. Environment safety

| Environment | Supabase project ref | Use for Collegedunia |
| --- | --- | --- |
| Production | `ulfpefapjpglqrqbmgxp` | **Forbidden** for integration tests / synthetic leads |
| QA | `wfjfqrhrvfxhtehipnwv` | **Required** for all future live/API tests |

### Worktree env state (Phase 2)

- New worktree has **no** `.env.local` (does not inherit shared Production credentials).
- Shared tree `.env.local` points at Production — **do not copy** into this worktree.
- QA runtime credentials for this worktree: **BLOCKER until provisioned** (see checklist §9).
- When provisioning, copy `.env.example` → `.env.local` and set keys for **QA only**. Confirm host contains `wfjfqrhrvfxhtehipnwv`. Fail closed if host is `ulfpefapjpglqrqbmgxp`.
- Do **not** copy Production `WEBSITE_API` / partner API keys into QA. Generate a fresh Collegedunia key in QA Integrations Hub after implementation.

---

## 3. Proposed API

### Endpoint (proposed — not live)

`POST /api/public/admissions/partners/collegedunia/{institutionId}`

### Authentication (proposed)

- Header `X-ISSM-Lead-Key: <api_key>` **or** `Authorization: Bearer <api_key>`
- Key stored encrypted on `admission_integrations` secrets for provider `COLLEGEDUNIA`
- Timing-safe compare (same pattern as Website API)
- Institution = path param + matching integration row; body cannot override tenant
- Enable/disable via integration `enabled` + status (`CONNECTED` / `DISABLED`)

### Idempotency (proposed)

Prefer, in order:

1. `Idempotency-Key` header  
2. Body `external_lead_id` / `request_id`  

Derived key: `collegedunia:{external_lead_id}` (or header value).  
Replays return durable receipt outcome without creating a second lead.

### Privileged keys (must strip / ignore)

`institution_id`, `assigned_to_user_id`, `preferred_assignee_id`, `force_unassigned`, `vendor_id`, `source`, `lead_id`, `api_key`, `service_role_key` (and camelCase variants).

### Server-forced attribution

| Field | Value |
| --- | --- |
| `provider` | `COLLEGEDUNIA` |
| `source` | `COLLEGEDUNIA` (never from client) |
| `utm_medium` / medium | Dynamic from partner payload → `receipt_ref` |
| Campaign | Dynamic → `external_form_or_campaign` + `receipt_ref.utm_campaign` |

### Request body (proposed)

```json
{
  "external_lead_id": "cd-987654321",
  "full_name": "Asha Rao",
  "email": "asha@example.com",
  "mobile": "9876543210",
  "course": "MBA",
  "city": "Hyderabad",
  "state": "Telangana",
  "utm_medium": "cpc",
  "utm_campaign": "mba-spring-2026",
  "submitted_at": "2026-11-20T08:00:00.000Z",
  "consent_given": true
}
```

### Response (proposed — mirrors website/vendor privacy-safe ack)

**201 CREATED**

```json
{
  "ok": true,
  "success": true,
  "result": "CREATED",
  "leadId": "<uuid>",
  "receipt_id": "<receipt_code_or_event_id>",
  "ack_status": "NEW_LEAD_CREATED",
  "message": "…"
}
```

**200 DUPLICATE / AMBIGUOUS** — no existing CRM lead id disclosure.  
**400 INVALID** — validation / consent denied.  
**401 UNAUTHORIZED** · **404** no enabled integration · **429** rate limit · **503** receipt not durable.

Partner-required alternate response format: **NOT VERIFIED** — confirm before go-live.

---

## 4. Lead field mapping

| Incoming | Internal target | Required | Notes |
| --- | --- | --- | --- |
| `external_lead_id` | `admission_leads.external_lead_id` + intake idempotency | Strongly recommended (contract should require) | Also `external_provider=COLLEGEDUNIA` |
| `full_name` | `first_name` + `last_name` (split) | Yes | Same as vendor portal |
| `email` | `email` | Optional in engine; recommend required commercially | Format check if present |
| `mobile` | `mobile` / `mobile_canonical` | Yes | 10–15 digit canonical rules |
| `course` | Programme resolve **or** enquiry text | Optional | See §5 |
| `city` | **No column** — append to `enquiry_summary`; store in `metadata` / `receipt_ref` | Optional | Same pattern as vendor portal / Shiksha |
| `state` | Same as city | Optional | No schema change required |
| `utm_medium` | `receipt_ref.utm_medium` | Optional | Dynamic |
| `utm_campaign` | `external_form_or_campaign` + `receipt_ref.utm_campaign` | Optional | Dynamic |
| `submitted_at` | `intake_received_at` / receipt received_at | Optional | Fallback: server now |
| `consent_given` | `receipt_ref.consent_state` | Policy TBD | Website rejects explicit false; recommend same |
| *(server)* source | `source` = `COLLEGEDUNIA` | Yes | Seed catalogue row |

### How Admissions staff see campaign / medium / city

| Data | Staff visibility |
| --- | --- |
| Source `COLLEGEDUNIA` | Lead desk source label / filters / attribution |
| Campaign | Lead `external_form_or_campaign`; intake receipt; source attribution `form_or_campaign` |
| Medium | Intake receipt `receipt_ref.utm_medium` (Integrations → Submissions / history) |
| City / state | Enquiry summary text on lead profile (e.g. `City: Hyderabad \| State: Telangana`) |
| Course (unmapped) | Enquiry summary e.g. `Course interest: MBA` |

No new `city` / `state` / `medium` columns on `admission_leads` unless product later requires structured filters (explicitly out of Phase 2 schema unless approved).

---

## 5. Course / programme mapping

### Schema (verified in migrations — not a live Production dump)

`public.programmes`: `id`, `institution_id`, `code`, `name`, `description`, `status` (`ACTIVE` \| `ARCHIVED`), audit columns.  
Unique per institution on lower(code) and lower(name).

Partner mappings: `admission_integration_programme_mappings`  
(`integration_id`, `external_value` → `programme_id` / offering).

### How to retrieve authoritative **Production** active programmes (read-only)

Do **not** use QA synthetic codes (`ACDEV-PROG`, `QA_REVIEW_PROG`, `XINST-A-PROG`) as real Collegedunia course list.

**Preferred (staff UI):** Admissions Manager → masters / programme options via `listCanonicalProgrammeOptions()`:

```sql
-- Read-only pattern (run only with approved Production read access)
select id, code, name, status
from public.programmes
where institution_id = '<ISSM_PRODUCTION_INSTITUTION_ID>'
  and status = 'ACTIVE'
order by name;
```

**Phase 2 status:** Live Production programme **list not fetched** (no Production queries executed; avoids credential misuse). Owner/Admissions must export ACTIVE codes before partner mapping configuration.

### Unknown course behaviour (proposed product rule)

Current intake engine: if `programmeCode` is supplied and does not resolve → `INVALID` / `UNKNOWN_PROGRAMME` (no lead).

**Collegedunia adapter proposed behaviour:**

1. Look up `course` in `admission_integration_programme_mappings` for this integration.  
2. If mapped → pass resolved internal `programme_code` / ids into intake.  
3. If **unmapped / unknown** → **do not** pass `programmeCode` into intake; create **programme-neutral** lead (`programme_id` null); retain original course in `enquiry_summary` (e.g. `Course interest: <raw>`).  
4. Never invent programme UUIDs or hardcode unverified codes.

This requires adapter-level handling (not a DB schema change). Document for Admissions: unmapped courses appear as Undecided programme + enquiry text until manually corrected / mapping added.

---

## 6. Reused services

| Capability | Module |
| --- | --- |
| Intake engine | `src/server/services/admissions/lead-intake.ts` + `intake/engine.ts` |
| Duplicate detection | RPC `admissions_intake_resolve_and_create_lead` + external id unique index |
| Auth / secrets | `integrations.ts` (`loadIntegrationForWebhook`, `loadIntegrationSecrets`, `safeTimingEqual`) |
| Programme mappings | `admission_integration_programme_mappings` + loaders |
| Source attribution | `lead-sources.ts` (`recordLeadSourceAttribution`) |
| Assignment | Intake assignment gateway / RPCs (CREATED only) |
| Receipts | `admission_integration_intake_events` |
| Rate limit | `admissions_consume_rate_limit` / website pattern |
| Ack payload | `vendor-acknowledgement.ts` |

---

## 7. Exact implementation file list (when approved)

### New

- `src/app/api/public/admissions/partners/collegedunia/[institutionId]/route.ts`
- `src/server/services/admissions/providers/collegedunia.ts`
- `src/lib/admissions/collegedunia-normalize.ts` (mappings + sanitize + enquiry builders)
- `tests/unit/admissions.collegedunia-*.test.ts` (contract, auth, mapping, unknown course, source)
- `docs/admissions-collegedunia-lead-api.md` (partner-facing contract after sign-off)
- `supabase/migrations/<timestamp>_admissions_collegedunia_source_seed.sql` (seed `COLLEGEDUNIA` source; **avoid** colliding with untracked WhatsApp `2026111114*`–`19*` in other trees)

### Update

- `src/lib/admissions/integration-hub-catalog.ts` — `implemented: true` only when route+adapter land; expand tabs (field/programme mapping)
- `src/components/admissions/integration-provider-guide.tsx` — replace “cannot connect” with setup steps
- `src/server/services/admissions/integrations.ts` — connection test path for `COLLEGEDUNIA` (key present / enabled; no outbound partner call required)
- Possibly small shared privileged-key helper extract from website contract (optional)

### Explicitly do **not** change (unless shared helper extract)

- Website lead route behaviour / source=`WEBSITE`
- Antigravity WhatsApp migrations
- Production env / allowlists in shared tree

---

## 8. Migration requirements

1. Seed system (or institution) lead source: code `COLLEGEDUNIA`, name `Collegedunia`, category `PARTNER`.  
2. Provider enum already includes `COLLEGEDUNIA` in integrations schema — **verify** on `main` before adding redundant constraint churn.  
3. No city/state columns.  
4. Integration row created via Hub (portal providers are not necessarily auto-ensured) — document Admin “Connect Collegedunia” + generate API key.  
5. Timestamp must be unique vs other in-flight branches.

---

## 9. Configuration (post-implementation)

1. QA `.env.local` → Supabase QA only + `ADMISSIONS_SECRETS_ENCRYPTION_KEY`.  
2. Admissions Admin (QA): create/enable `COLLEGEDUNIA` integration; generate API key; store once.  
3. Configure programme mappings for partner course strings.  
4. Assignment rules: existing engine (or leave unassigned per policy).  
5. Email/WhatsApp acknowledgements: **remain gated / off**.  
6. Share with Collegedunia only after QA proof + partner contract acceptance: URL, key rotation process, sample payloads — never service-role keys.

---

## 10. Test plan

| # | Case | Expected |
| --- | --- | --- |
| 1 | Valid lead | 201 CREATED; source `COLLEGEDUNIA`; campaign/medium retained |
| 2 | Missing name/mobile | 400 INVALID |
| 3 | Invalid email/mobile | 400 |
| 4 | Duplicate mobile (open lead) | 200 DUPLICATE; no second lead |
| 5 | Repeated `external_lead_id` | Idempotent replay |
| 6 | Unknown course | Programme-neutral CREATED + course in enquiry |
| 7 | Missing optional campaign | CREATED; campaign null OK |
| 8 | Dynamic medium/campaign | Visible on receipt / form_or_campaign |
| 9 | Bad API key | 401 |
| 10 | Concurrent same id | Single lead |
| 11 | Wrong institution key | 401/404; no cross-tenant write |
| 12 | Website API regression | Existing website unit/contract tests still pass |
| 13 | Assignment / CRM events | CREATED → assign attempt + timeline |
| 14 | Acknowledgements | No outbound email/WA by default |
| 15 | Rate limit | 429 when bucket exhausted |
| 16 | PII-safe logs | No raw mobile/email/secrets in log fields |
| 17 | Consent denied | 400 if policy mirrors website |

All live hits: **QA only**, synthetic PII.

---

## 11. Risks and blockers

| Risk / blocker | Severity |
| --- | --- |
| QA Supabase credentials not present in Collegedunia worktree | **BLOCKER** for live QA tests |
| Partner contract (URL/auth/response/retry) not confirmed | **BLOCKER** for Production handoff |
| Production ACTIVE programme list not yet exported | **BLOCKER** for real course mapping / partner course list |
| Shared tree Production `.env.local` misuse if Cursor opens wrong folder | High — keep Cursor rooted on `ISSM-os-collegedunia` |
| Migration timestamp collisions with WhatsApp/other agents | Medium — coordinate timestamps |
| Current engine rejects unknown `programmeCode` if adapter mistakes | Medium — adapter must omit code when unmapped |
| Preview deploy may skip builds unless allowlisted | Medium — local/QA Preview policy |

---

## 12. Readiness to implement

| Gate | Status |
| --- | --- |
| Isolated worktree + branch from `origin/main` | **READY** |
| Option C design frozen in this doc | **READY** |
| QA env in worktree | **NOT READY** (credentials missing) |
| Partner contract sign-off | **NOT READY** |
| Production programme export | **NOT READY** |
| Explicit approval to write application code / migrations | **WAITING** |

**Implementation may start only after explicit approval.** Prefer starting code against unit tests first even before QA credentials arrive; do not run live intake until QA env is verified.
