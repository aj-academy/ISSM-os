# Source verification (downloaded PHP — updated 2026-11-12 evening)

Original files live **outside Git**:
`D:\ISSM ADMISSION\ISSM-website-source-readonly\php` (**19 files**).
Do not commit originals (embedded credentials present).

## New files (batch 2)

| File | Role |
| --- | --- |
| `Contact-us.php` | **301 redirect** → `https://issm.in/` — not a writer |
| `home.php` | **301 redirect** → `https://issm.in/` — not a writer |
| `index.php` | WordPress front controller (`wp-blog-header.php`) |
| `getapplication___copy.php` | JSON **reader** of Forminator form **`2313`** (`wp_frmt_form_entry*`) |
| `camsuccess.php` | Camspay **success** callback — decrypt, mail, DB upsert |
| `camfailure.php` | Camspay **failure** callback — decrypt, DB upsert |
| `camspaystatuscheck.php` | CLI **requery cron** for `camspay_status=FAILURE` rows |
| `__camsuccess.php` / `__camfailure.php` | Alternate/backup themed copies of success/failure handlers |

## Writers vs readers (authoritative)

| Flow | Actual writer | Evidence | ISSM API |
| --- | --- | --- | --- |
| Formal application (pre-pay) | `applicationprocess.php` → `INSERT applied_students` | POST from `Application.php` | **Applications API** |
| Formal application (paid) | `camsuccess.php` (RC111) → upsert `applied_students` + `INSERT Registered_Student_List` | Camspay `successurl` | Applications API (idempotent same `application_ref`) |
| Payment failure | `camfailure.php` → upsert `applied_students` (`Registered_Student_List` insert **commented out**) | Camspay `failureurl` | Do **not** treat as paid application |
| Get In Touch / home enquiry | **WordPress Forminator form `2313`** | `getapplication___copy.php` selects `form_id = 2313` | **Leads API** via WP connector |
| Legacy enquiry list | Unknown historical writer to `getintouchlatest` | `getapplication.php` still SELECTs that table | Separate legacy store; do not invent PHP writer |
| Brochure | **WordPress Forminator form `2255`** | `broucher_entry_list.php` | **Leads API** via WP connector |

`Contact-us.php` / `home.php` are **not** enquiry writers.

## Application payment flow

```
Application.php
  → POST applicationprocess.php
      → notify email (best-effort)
      → INSERT applied_students (application_ref, amount_paid hard-coded 999.00)
      → auto-POST Camspay (prod URL; amount hard-coded "999.00")
  → camsuccess.php  (resc == RC111)
      → receipt email (prose says ₹999; table uses gateway amount)
      → INSERT Registered_Student_List (if new email+mobile)
      → UPDATE/INSERT applied_students with gateway amount + camspay_* fields
  → camfailure.php
      → UPDATE/INSERT applied_students with failure status
  → camspaystatuscheck.php (cron)
      → requery FAILURE rows; on CAPTURED may call legacy issmbschool.com URL + fix Registered_Student_List
```

Missing host includes (still not downloaded): `includes/db.php`, `includes/camsfunc.php`.

## Fee discrepancy (do not change without authorization)

| Location | Behaviour |
| --- | --- |
| `applicationprocess.php` `$amount` branch | `location2 == "Malaysia"` → **1199.00**, else **999.00** |
| Camspay request `amount` | Hard-coded **`"999.00"`** (ignores `$amount`) |
| Initial `applied_students.amount_paid` | Hard-coded **`999.00`** |
| Success email body prose | Hard-coded **₹999** |
| Success email / DB after pay | Uses **gateway** `amount` field |

**Conclusion:** Source *intends* a Malaysia surcharge in one variable, but the payment initiation path always sends **999.00**. Integration must **not** alter fees. Record `application_fee_hint` from the branch for CRM metadata only; charged amount comes from gateway after pay.

## University / programme

`location2` ∈ {`Malaysia`,`Alagappa`} only — preferred university preference, **not** ISSM offering codes.
Admissions must supply open QA `programme_code` / `offering_code` (or `offering_id`) per university before enabling the bridge on staging.

## Staging hook points (sanitized fragments in `staging/`)

1. **Primary:** after `applied_students` INSERT in `applicationprocess.php`, before Camspay HTML — forward with `$applicationRefNo`.
2. **Optional idempotent:** after successful DB upsert in `camsuccess.php` (RC111) — same `trxnid` / `application_ref` so Application API dedupes; enriches payment fields if API accepts them.
3. **Never** forward from `camfailure.php` as a paid application.
4. Get In Touch / brochure: **no PHP patch** — enable WP Forminator connector for `2313` + `2255` on staging WP.

## Security notes (no secret values)

- Embedded SMTP/DB credentials in multiple PHP files → rotate via ops; keep downloads outside Git.
- Callback handlers use string-concatenated SQL.
- `getapplication___copy.php` sets `Access-Control-Allow-Origin: *` and enables display_errors.
- `camspaystatuscheck.php` references a legacy Cloudways filesystem path and a non-ISSM-os application URL.
