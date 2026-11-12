# QA browser acceptance — eSSL daily-summary (synthetic only)

**Env:** shared QA only · **CSV:** `fixtures/hr/qa-essl-daily-summary-acceptance.csv`  
**Forbidden:** real October client CSV · Production · approving `Default`

## Preconditions (after separate QA write approval)

1. Apply migrations in order (QA only):
   1. `supabase/migrations/20261111114500_hr_attendance_daily_summary_import.sql`
   2. `supabase/migrations/20261111143000_hr_attendance_blocked_mapping_state.sql`
2. Confirm existing campuses: **Alagappa**, **Malaysian** (ISSM). Do not create duplicates.
3. Ensure synthetic employees + ACTIVE biometric maps for `QA-1001`…`QA-1005`. Leave `QA-UNKNOWN` unmapped.
4. Sign in as Global Super Admin for ISSM institution.

## Steps

1. **Preview (blocked)**  
   Super Admin → HR → Attendance import → upload synthetic CSV.  
   Expect format `DAILY_SUMMARY`, company rows for C1/C2/Default, `BLOCKED_MAPPING` until maps approved, filters/pagination usable.

2. **Company mapping**  
   Approve `ISSM C1` → Alagappa, `ISSM- C2` → Malaysian via UI (confirm + audit).  
   Do **not** approve `Default`. Re-preview: Default stays `BLOCKED_MAPPING`.

3. **Import**  
   Commit import. Expect accepted/needs-review punches for mapped employees; no punches for Default / `QA-UNKNOWN`; SE does not invent OUT.

4. **Duplicate detection**  
   Re-upload same file. Expect duplicate summary rows; no second punch set for identical content hashes.

5. **Attendance history**  
   Verify IN/OUT for accepted pairs; missing OUT / SE / ambiguous visible as review, not fabricated.

6. **Filters**  
   Exercise date range, validation state, `SE_MARKER`, `MISSING_OUT`, `BLOCKED_MAPPING`, unmatched.

7. **Raw-punch regression**  
   Upload a tiny synthetic raw-punch CSV; confirm path still `RAW_PUNCH` and imports normally.

## Pass criteria

- Default never approved / never imported.  
- No real client data used.  
- Audit event for each company map approval.  
- Idempotent re-import.
