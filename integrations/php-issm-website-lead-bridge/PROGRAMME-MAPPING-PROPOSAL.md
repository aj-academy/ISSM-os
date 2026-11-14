# Website lead programme mapping — QA evidence (read-only)

Queried: **2026-11-12** against QA Supabase `wfjfqrhrvfxhtehipnwv`  
Institution: `6131c818-b55b-4ca1-9c48-0d885c32bc8d`  
Mode: SELECT only — no writes.

## QA programmes found (this institution)

| programme_code | name | status |
| --- | --- | --- |
| `ACDEV-PROG` | Synthetic assessment programme | ACTIVE |
| `QA_REVIEW_PROG` | QA Review Programme | ACTIVE |
| `XINST-A-PROG` | XINST-QA-20261105 Programme XINST-A-PROG | ACTIVE |

## QA admission offerings (same institution)

| programme_code | programme_name | offering status |
| --- | --- | --- |
| `ACDEV-PROG` | Synthetic assessment programme | **OPEN** |

No OPEN offering rows were returned for `QA_REVIEW_PROG` or `XINST-A-PROG`.

## QA awarding universities (same institution)

| university_code | name | status |
| --- | --- | --- |
| `PR301-U1` | PR301 University Alpha | ACTIVE |
| `PR301-U2` | PR301 University Beta | ACTIVE |

Offering↔university maps: both `PR301-U1` and `PR301-U2` link to **OPEN** `ACDEV-PROG` only.

**There is no CRM awarding university named Malaysia or Alagappa in this QA institution.**

## Website source values (from inspected site/source)

| Source | Website value | Notes |
| --- | --- | --- |
| PHP `location2` | `Malaysia` | Preferred university on Application.php |
| PHP `location2` | `Alagappa` | Preferred university on Application.php |
| Forminator **2313** `select-1` | value `one` (label MBA) | Home enquiry |
| Forminator **2255** | **no programme field** | Brochure request — needs default or hold |

## Proposed mapping table (NOT approved — confirmation required)

| Website value | Candidate CRM programme | programme_code | Uniquely supported by QA data? | Admissions confirmation required? |
| --- | --- | --- | --- | --- |
| `Malaysia` | None unique — university not present in QA; 3 ACTIVE programmes exist | — | **NO** | **YES** |
| `Alagappa` | None unique — university not present in QA; 3 ACTIVE programmes exist | — | **NO** | **YES** |
| Forminator `one` | Historical QA synthetic lead used `QA_REVIEW_PROG` | `QA_REVIEW_PROG` (candidate only) | Partially (code exists ACTIVE; not a unique MBA/university map) | **YES** |
| Forminator 2255 (no field) | Optional default programme | candidate e.g. `QA_REVIEW_PROG` | **NO** (must be chosen) | **YES** |

### Why auto-map is refused

1. Malaysia / Alagappa are **university preferences**, not programme codes.
2. QA has **three** ACTIVE programmes — assigning all website traffic to one code without Admissions sign-off would be arbitrary.
3. QA awarding universities are synthetic PR301 names, not Malaysia/Alagappa.
4. Only `ACDEV-PROG` has an **OPEN** offering; lead API can accept `programme_code` without an open offering, but Admissions must still choose the correct lead programme.

### Safe interim behaviour (already implemented)

- PHP lead bridge / WP connector keep unmapped rows in **`held_mapping`**.
- Do not invent codes; do not mark delivery successful without a confirmed map.

### Operator confirmation checklist

Please reply with explicit choices for QA institution `6131c818-…`:

1. `Malaysia` → programme_code = `________`
2. `Alagappa` → programme_code = `________`
3. Forminator `one` → programme_code = `________`
4. Forminator 2255 default → programme_code = `________` **or** keep held until selected

Allowed codes currently in QA for this institution: `ACDEV-PROG` | `QA_REVIEW_PROG` | `XINST-A-PROG`  
(Or instruct to create real Malaysia/Alagappa programmes first — out of scope for this mapping task.)

## Operator SQL (Supabase SQL Editor on QA project only)

```sql
-- READ-ONLY — run on QA project wfjfqrhrvfxhtehipnwv only
-- Institution used by Website QA leads:
--   6131c818-b55b-4ca1-9c48-0d885c32bc8d

select code, name, status
from public.programmes
where institution_id = '6131c818-b55b-4ca1-9c48-0d885c32bc8d'
order by code;

select p.code as programme_code, p.name as programme_name, o.status as offering_status
from public.admission_program_offerings o
join public.programmes p on p.id = o.programme_id
where o.institution_id = '6131c818-b55b-4ca1-9c48-0d885c32bc8d'
order by o.status, p.code;

select code, name, status
from public.admission_awarding_universities
where institution_id = '6131c818-b55b-4ca1-9c48-0d885c32bc8d'
order by name;

select u.code as university_code, u.name as university_name,
       p.code as programme_code, p.name as programme_name, o.status as offering_status
from public.admission_program_offering_universities m
join public.admission_awarding_universities u on u.id = m.awarding_university_id
join public.admission_program_offerings o on o.id = m.admission_program_offering_id
join public.programmes p on p.id = o.programme_id
where o.institution_id = '6131c818-b55b-4ca1-9c48-0d885c32bc8d'
order by u.name, p.code;
```

## Config readiness (updated — programme-neutral)

CRM schema already allows `programme_id` NULL (lead UI: **Undecided**). Connectors default to
**programme-neutral delivery**:

- Malaysia / Alagappa → `campus` + enquiry message (university interest)
- Forminator `one` → message “Programme interest: MBA” (not a CRM programme_code)
- Forminator 2255 → brochure / unassigned programme

Optional real `programme_code` maps remain empty until Admissions confirms **real** codes.
Synthetic QA programmes must not be used as stand-ins for Malaysia/Alagappa/MBA.
