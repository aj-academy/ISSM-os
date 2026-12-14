# ISSM-OS — FINAL ACADEMICS RELEASE CLOSURE REPORT (corrected package)

**Developer:** NIKHILESH  
**Branch:** `fix/nikhilesh-academics-workflow-stabilization`  
**HEAD:** `96d89ab0` (verify with `git rev-parse --short HEAD` if local commits differ)  
**QA:** `wfjfqrhrvfxhtehipnwv`  
**Production:** not accessed  
**Date:** 2026-12-11  

## Final status

# BLOCKED_WITH_EXACT_ACTION_REQUIRED

**Exact action:** NIKHILESH must execute the corrected rollback-only SQL in the official QA SQL Editor and return the Notices/results.

Dashboard: https://supabase.com/dashboard/project/wfjfqrhrvfxhtehipnwv/sql/new  

Instructions: `docs/performance/evidence/final-closure/NIKHILESH_QA_SQL_EDITOR_EXECUTION.md`

Primary script: `docs/performance/evidence/final-closure/CHATGPT_QA_CONSOLIDATED_ROLLBACK_VALIDATION.sql`

---

## 1. Actual completed implementation (this session)

| Item | Status |
|---|---|
| Corrected SQL package defects (12 listed) | Done in consolidated script + FORWARD |
| Class-teacher operational scope compatibility | Hardened in FN3 FORWARD |
| Temporary ACL-preserving probes for FN2/5/6/7 | Done (`__issm_qa_probe_*`, rolled back) |
| Houses/Mentors 404 | Redirect pages → `/academics/admin/academic?tab=houses\|mentors` |
| Import Faculty nav | Removed again (Staff Invitations retained) |
| Integrated timetable freeze | Remains disabled |
| Document Compliance scripts | Present (forward/rollback/rollback-only) |
| Cursor QA SQL execution | Unavailable (no MCP / token / CLI auth / DB URL) |

---

## 2. Actual SQL executed

**None against QA postgres from Cursor in this session.**  
Authorized alternatives checked and unavailable:

1. Supabase MCP — none  
2. Supabase CLI — present but unauthenticated / transport error  
3. Management API token — not set  
4. DATABASE_URL / psql — not available  

---

## 3–4. Security tests / authorization results

Not executed on live QA yet. Packaged corrected assertions cover FN1–FN8 positive/negative, including FN2/5/6 priority, placements isolation, campus revocation, exact coordinator/faculty counts, and fail-closed negative handling (no silent pass on unauthorized success).

PASS requires Notice: `ALL_SECURITY_AND_ROLE_ASSERTIONS_PASSED (developer=NIKHILESH)`

---

## 5. Rollback integrity

Script ends with `ROLLBACK` only (verified: no COMMIT).  
After run: re-execute `00_BASELINE_READONLY.sql` and confirm unchanged baseline.

---

## 6. Document Compliance

Tables still absent on QA (last PostgREST evidence).  
Rollback-only + forward/rollback scripts ready. NOT_CONFIGURED ≠ complete.

---

## 7. Remaining failures / blockers

1. **QA SQL not yet executed by an authorized operator** (this is the release blocker).  
2. PHP unit fixture: environmental — `php` not on PATH; test hardcodes missing `D:\ISSM ADMISSION\...\php.exe`. Unrelated to Academics; not silently waived if CI requires it.  
3. Permanent QA install not started (awaiting validation PASS + explicit approval).

---

## 8. Permanent QA installation + rollback (after PASS + approval)

**Install order**

1. `ACADEMICS_P0_SECURITY_FUNCTIONS_FORWARD.sql`  
2. `QA_BENCHMARK_MEMBERSHIPS_AND_FACULTY_FORWARD.sql`  
3. `DOCUMENT_COMPLIANCE_FORWARD.sql`  

**Do not install** `TIMETABLE_ATOMIC_RPC_FORWARD.sql`

**Expected post-install (if baseline unchanged)**

- memberships: 3213  
- faculty assignments total: 35  
- faculty assignments active: 33  
- enrolments: 3007  

**Rollback**

1. `QA_BENCHMARK_MEMBERSHIPS_AND_FACULTY_ROLLBACK.sql`  
2. `ACADEMICS_P0_SECURITY_FUNCTIONS_ROLLBACK.sql` (replace with LIVE snapshot from Notices if defs differ)  
3. `DOCUMENT_COMPLIANCE_ROLLBACK.sql`  

---

## 9. Functional acceptance (app)

| Check | Result |
|---|---|
| localhost:3016 health | Previously OK |
| ALU Admin workspace pages | Previously loaded (HTTP 200) |
| Houses/Mentors canonical tabs | Present under Academic Setup |
| Houses/Mentors deep links | Redirects added this session (requires compiled app refresh) |
| Faculty Import action | Nav link removed; `/faculty/import` redirects to Staff Invitations |
| Student Add / Bulk Import | Retained |
| Integrated atomic allocation | Frozen |

Full dual-campus data acceptance remains blocked until memberships are validated/installed.

---

## 10. CI / build

- Typecheck: run in session (pass on prior cycle; re-run after local edits)  
- Affected unit tests: Houses/Mentors routes added to inventory; Import Faculty assertion must pass after nav removal  
- Full unit suite prior: 726/727; sole fail = PHP env fixture  
- No commit / push / merge / deploy performed  

---

## 11. Git

- Branch: `fix/nikhilesh-academics-workflow-stabilization`  
- Do not disturb Antigravity multi-login worktree  

---

## 12. Required final approval path

1. NIKHILESH runs SQL Editor Steps 1–3 and returns results.  
2. On PASS → status becomes **READY_FOR_PERMANENT_QA_APPROVAL**.  
3. After explicit install approval + verified install + functional acceptance → **READY_FOR_MERGE_APPROVAL**.  

**Current accurate status: BLOCKED_WITH_EXACT_ACTION_REQUIRED**
