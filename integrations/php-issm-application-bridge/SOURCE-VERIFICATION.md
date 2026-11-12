# Source verification (downloaded PHP — 2026-11-12)

Original files live **outside Git**:
`D:\ISSM ADMISSION\ISSM-website-source-readonly\php` (10 files).
Do not commit originals (they contain embedded credentials).

## Inventory

| File | Role |
| --- | --- |
| `Application.php` | Public form page (WordPress-themed). **Not** a DB writer. |
| `applicationprocess.php` | **Application submission writer** + Camspay redirect. |
| `check_duplicate.php` | AJAX duplicate check against `Registered_Student_List` (read). |
| `registeredapplicantlist.php` | Login-walled **list UI** (reader). AJAX → `registeruserdataget.php`. |
| `registeruserdataget.php` | JSON **reader**: `Registered_Student_List` ⟕ `applied_students`. |
| `getintouch.php` | Login-walled enquiry **list UI** (reader). AJAX → `getapplication.php`. |
| `getintouchdata.php` | Alternate enquiry list UI (reader). |
| `getintouch_copy.php` | Login-walled enquiry list UI (reader). AJAX → `getapplication___copy.php` (**file not downloaded**). |
| `getapplication.php` | JSON **reader**: `SELECT * FROM getintouchlatest`. |
| `broucher_entry_list.php` | Login-walled brochure list **reader** of Forminator form `2255`. |

## Writers vs readers

| Flow | Form / page | Actual writer | ISSM API |
| --- | --- | --- | --- |
| Formal application | `Application.php` → POST `/applicationprocess.php` | `applicationprocess.php` → `INSERT applied_students` | **Applications API** |
| Registered applicants admin | list only | N/A (reads `Registered_Student_List` + `applied_students`) | N/A |
| Get In Touch admin lists | list only | **Writer NOT in download set**; table `getintouchlatest` | Leads API **only after** writer identified |
| Brochure admin list | Forminator `2255` entries | **WordPress Forminator** (WP tables `frmt_form_entry*`) | **Leads API** via WP connector |
| Home enquiry (observed separately) | Forminator `2313` | **WordPress Forminator** | **Leads API** via WP connector |

## Application DB write (from source)

After POST, `applicationprocess.php`:

1. Reads POST fields (no strong server-side required-field validation beyond isset($_POST)).
2. Sends notification email via PHPMailer (SMTP credentials **embedded — rotate**).
3. Computes fee branch: `location2 == "Malaysia"` → 1199.00 else 999.00 (note: Camspay payload amount is hard-coded `"999.00"` in source — ambiguity).
4. Builds `application_ref` = `ISSM` + `APPREG` + `YmdHis` + 4-digit random.
5. Reads `cams_details` (payment keys).
6. Inserts into **`applied_students`** unless duplicate email+application_ref (near-impossible same ref).
7. Auto-posts encrypted form to Camspay production URL.

Commented-out historical insert into **`Registered_Student_List`** (not active in current writer).

Duplicate AJAX still queries **`Registered_Student_List`** — may diverge from `applied_students` if list insert stays disabled.

## University / programme (source evidence only)

| `location2` value | UI label | Source meaning | ISSM `programme_code` / `offering_code` |
| --- | --- | --- | --- |
| `Malaysia` | Malaysia University | Preferred university preference; fee branch 1199 | **NOT in PHP source** — operator/Admissions must map |
| `Alagappa` | Alagappa University | Preferred university preference; fee branch 999 | **NOT in PHP source** — operator/Admissions must map |

Footer copy: “MBA Industry Integrated - Alagappa University” / “MALAYSIA UNIVERSITY - MBA” — marketing text only, not API codes.

Exam centre `location` options in form: currently **Chennai** only (+ null placeholder).

## Missing includes / related handlers (not downloaded)

- `includes/db.php` — DB connection used by applicationprocess / check_duplicate
- `includes/camsfunc.php` — `getchecksum`, `encrypt_decrypt`
- `camsuccess.php` / `camfailure.php` — payment callbacks (may update payment fields / lists)
- `getapplication___copy.php` — referenced by `getintouch_copy.php`
- Public Get In Touch / brochure **submit** PHP (if any non-Forminator path)
- Forminator form definitions themselves (WP admin / DB)

## Security (do not paste secret values)

Downloaded PHP embeds SMTP and MySQL credentials in plaintext. Treat as compromised for ops purposes: **rotate** those credentials via approved secret process; never commit originals into ISSM-os; keep analysis on sanitized excerpts only.
