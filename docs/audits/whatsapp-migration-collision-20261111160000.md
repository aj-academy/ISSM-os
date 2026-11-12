# Migration collision repair — `20261111160000` (PR #325)

## Collision

| Side | File | SHA-256 (content) |
|------|------|-------------------|
| WhatsApp (feature branch, pre-repair) | `20261111160000_admissions_whatsapp_inbound_conversations.sql` | `701f2d23965d6d42bce1c6a06416f5d99761d59884848fc648a157580a9f9dc9` |
| HR (`main`) | `20261111160000_hr_vendor_company_map_institution_campus_fk.sql` | `6b08a68abcf89730651733bc02a7b2b7da257f397ed46504fbd87241810e8b9f` |

Git blob SHAs (pre-repair): WhatsApp `6170b6ba…`, HR `8e0f295f…`.

CI failed on the merge-with-`main` tree because two files shared version `20261111160000`.

## QA ledger / schema evidence (`wfjfqrhrvfxhtehipnwv`) — read-only

| Version | Name | Meaning |
|---------|------|---------|
| `20261111160000` | `20261111160000_admissions_whatsapp_inbound_conversations.sql` | WhatsApp W3 SQL **applied** (`created_by=whatsapp-w3-qa-migrate-and-verify`) |
| `20261111091151` | `hr_vendor_company_map_institution_campus_fk` | HR FK already applied via Management API-style ledger |

Schema checks:

- WhatsApp tables present: `admission_whatsapp_conversations`, `admission_whatsapp_messages`, `admission_whatsapp_webhook_events`
- HR constraint present: `hr_attendance_vendor_company_maps_institution_campus_fkey`
- Campus unique index present: `campuses_institution_id_id_uidx`

Production (`ulfpefapjpglqrqbmgxp`): **not modified**; no production migration run.

## Code-only repair (implemented)

Rename WhatsApp W3 to a free timestamp **between** W3’s former slot and W4, preserving SQL body bytes:

- From: `20261111160000_admissions_whatsapp_inbound_conversations.sql`
- To: `20261111160100_admissions_whatsapp_inbound_conversations.sql` (same content SHA-256)

Effects:

- Merged tree with `main`: HR keeps `20261111160000`; WhatsApp is `20261111160100` — unique.
- Fresh / future environments apply HR then WhatsApp in order, then W4+.
- QA historical ledger row `20261111160000` (WhatsApp name) is **left unchanged** in this repair.

## Why not re-apply W3 SQL on QA

W3 includes non-idempotent `CREATE POLICY` / `CREATE TRIGGER` statements. Re-executing under `20261111160100` would fail after objects already exist. Do **not** mark the new version applied without approval, and do **not** rewrite the historical `20261111160000` row.

## Approved QA ledger reconciliation (stop — requires separate approval)

Do **not** run until explicitly approved. No Production. Leave historical WhatsApp row intact.

Preconditions (verify read-only first):

1. `version=20261111160000` name equals `20261111160000_admissions_whatsapp_inbound_conversations.sql`
2. WhatsApp tables + RLS still present
3. `version=20261111160100` **absent**
4. HR objects still present under `20261111091151` (or equivalent)

Approved procedure (ledger insert only — **no SQL body execution**):

```sql
-- APPROVAL REQUIRED. QA project wfjfqrhrvfxhtehipnwv only.
-- Equivalence: W3 effects already applied under 20261111160000.
begin;

insert into supabase_migrations.schema_migrations
  (version, name, statements, created_by, applied_at)
select
  '20261111160100',
  '20261111160100_admissions_whatsapp_inbound_conversations.sql',
  statements,
  'whatsapp-collision-repair-equivalence',
  now()
from supabase_migrations.schema_migrations
where version = '20261111160000'
  and name = '20261111160000_admissions_whatsapp_inbound_conversations.sql'
  and not exists (
    select 1 from supabase_migrations.schema_migrations
    where version = '20261111160100'
  );

commit;
```

Post-check: `20261111160100` present once; WhatsApp objects unchanged; HR constraint unchanged; `live_enabled` still false.

## Operator rules

1. Do not delete or rewrite the historical QA `20261111160000` WhatsApp ledger row.
2. Do not execute HR `20261111160000` SQL against QA (already applied as `20261111091151`).
3. Do not run this reconciliation on Production.
4. QA migrate scripts treat historical `20261111160000` WhatsApp name as satisfying the W3 prerequisite until the approved insert lands.
