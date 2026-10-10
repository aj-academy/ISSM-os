# Awarding University — Existing Data Audit

**Status:** Classification only. **BACKFILL: NOT EXECUTED.**

## Scope

Active applications, issued/accepted offers, confirmed admissions, and handed-over students
as of the awarding-university feature introduction.

## Classification rules

| Class | Meaning |
| --- | --- |
| `SAFE_DETERMINISTIC_BACKFILL` | Exactly one ACTIVE offering↔university mapping exists for the application's offering, and no conflicting offer/confirmation university evidence. |
| `NEEDS_REVIEW` | Zero or multiple ACTIVE mappings, or conflicting identity across application / offer / confirmation / enrolment. |
| `NOT_APPLICABLE` | Cancelled applications, withdrawn/expired offers with no confirmation, or records outside university-aware lifecycle. |

## Policy (this phase)

- Do **not** guess university for existing records.
- Do **not** auto-backfill confirmations or enrolments.
- DRAFT/SUBMITTED applications without university: Admissions selects before offer/confirm.
- Confirmed admissions without university: remain `NEEDS_REVIEW` until privileged correction (out of scope).

## Recommended review queries (run after migration apply)

1. Applications with null `awarding_university_id` and status in (`DRAFT`,`SUBMITTED`).
2. Offers ISSUED/ACCEPTED with null `awarding_university_id`.
3. Confirmations CONFIRMED with null `awarding_university_id`.
4. Enrolments from handover with null `awarding_university_id`.
5. Offerings with 0 or >1 ACTIVE university mappings (configuration gaps).

## Result

No production backfill performed in implementation task.
Database deployment deferred to controlled apply-one after PR merge.
