# Global confirmation + toast inventory (2026-11-16)

**Branch:** `feature/issm-data-isolation-student-faculty-20261116`  
**Scope:** UX consistency layer only. No Production writes. No app-wide redesign.

## Existing systems (reused)

| System | Path | Notes |
|--------|------|-------|
| Academic toast | `src/components/academic/academic-toast.tsx` | SUCCESS/ERROR/WARNING/INFO, a11y, dedupe |
| Global toast alias | `src/components/feedback/issm-toast.tsx` | Re-exports Academic toast |
| Academic confirm | `src/components/academic/academic-confirm-dialog.tsx` | Academics Archive/Publish/etc. — retained |
| Admissions confirm | `src/components/admissions/ui/confirm-dialog.tsx` | AdmissionsModal-based — retained |
| Global confirm | `src/components/feedback/issm-confirm-dialog.tsx` + provider | New cross-module standard |
| Confirm submit helper | `src/components/feedback/confirm-submit-button.tsx` | Confirm → then form submit |
| Feedback mount | `IssmFeedbackProvider` in `(protected)/layout` + vendor layout | Toasts available beyond Academics |

## Module coverage status (honest)

| Module | Inventory status | Confirm coverage | Toast coverage |
|--------|------------------|------------------|----------------|
| Global Super Admin | Partial (workspace greps) | Existing custom dialogs in users/campuses/module-admins — **not fully migrated** | Via protected layout provider |
| Admissions / Lead CRM / Applications | Partial | Archive, bulk lead archive, document quarantine, MET publish/leave use `useIssmConfirm`. Most other submits still have no confirm. `AdmissionsConfirmDialog` has no callers. | Via protected layout provider |
| Academics admin / mapping / houses | Partial | Existing `AcademicConfirmDialog` reused | Via provider |
| Faculty self-profile | Implemented | IssmConfirm SAVE | Toast after server result |
| Student self-profile | Implemented | IssmConfirm SAVE | Toast after server result |
| People (students/faculty admin) | Partial | Delete already confirmed; Create/Update use ConfirmSubmitButton | Existing toasts |
| Attendance | Inventoried as present; **not migrated** | Mixed | Mixed |
| Assessments / Marks / Timetable | Inventoried; existing confirms in places | Mixed | Mixed |
| Placements / Interviews | Inventoried; some confirms | Mixed | Now has provider (was Academics-only before) |
| HR / Vendor | Inventoried lightly | Vendor layout now has provider; mutations **not fully wired** | Provider mounted |
| Reports / Notifications | Not fully enumerated | — | — |

## Approximate mutation surface (grep-based, not exclusive)

Patterns searched: `AcademicConfirmDialog`, `AdmissionsConfirmDialog`, `window.confirm`, `toast.success` / `useAcademicToast`, delete/remove confirm state, form submit actions.

- Files referencing confirm dialogs / `window.confirm`: ~30 component files
- Files referencing academic toast hooks: ~35 component files
- **Not claimed as complete enumeration of every Save/Edit/Update/Delete control in the app**

## Implemented in this change set

1. Global `IssmFeedbackProvider` (toast + confirm) for protected + vendor shells
2. Standard confirm copy (`SAVE` / `EDIT` / `UPDATE` / `DELETE` / `BULK_DELETE`)
3. `ConfirmSubmitButton` + `useIssmConfirm`
4. Wired: faculty self-profile Save, student self-profile Save, people Create/Update, sign-out-all-devices
5. Removed Academics-only toast nesting (single provider)

## Follow-up from inventory ([Inventory confirm toast mutations](d2db3060-1dbd-4027-8995-24cc8664bc88))

Verified counts (string hits, not unique buttons):

- `type="submit"` under components: ~311 (Admissions ~185, Placement ~76)
- `window.confirm` call sites before this follow-up: 13 across 10 files
- `AcademicConfirmDialog` JSX sites: 14 (retained)
- `AdmissionsConfirmDialog`: exported only — **no runtime consumers** (not “reused”)
- `useIssmToast`: alias only; call sites still use `useAcademicToast`

`window.confirm` removed from application components. Those flows now use `useIssmConfirm`. Sync modal `beforeClose` handlers open the dialog and return false until the user confirms.

## Coverage after the remaining-upgrade pass

| Action class | Implemented | Not implemented |
|--------------|-------------|-----------------|
| Save / Update | Faculty profile, student contact, people create/update via `ConfirmSubmitButton` | Most of ~311 `type="submit"` controls, especially Admissions (~185) and Placements (~76) |
| Edit (open only) | People edit still opens the editor; confirm is on Save | No extra confirm on every Edit button |
| Delete | People deactivate dialog retained; document quarantine, setup archive, question remove | Other delete/remove buttons that never had a confirm |
| Bulk | Lead archive | Other bulk mutations |
| Toast | Protected + vendor shells via `IssmFeedbackProvider` | Admissions still mostly inline alerts; `useIssmToast` is unused at call sites (`useAcademicToast` remains) |

## Form submit pass (not whole-app verification)

`IssmFormConfirmListener` confirms a `<form>` only when it has `data-issm-confirm` of save, update, delete, or bulk. Search, filters, login, and sign-out were left unmarked. Forms that already call `confirm()` or sit in `DeleteConfirmButton` / `AcademicConfirmDialog` were not tagged again.

Tagged forms ask before the server action. Cancel does not submit. `ConfirmSubmitButton` sets a bypass so it does not open a second dialog.

This does not cover click handlers that call server actions without a form submit, and it does not add a success toast where the handler never had one.

This is not whole-application mutation coverage.

## Explicitly unimplemented

- Migrating every Admissions/Placement/HR/Attendance submit (~300) onto `ConfirmSubmitButton`
- Replacing the 14 `AcademicConfirmDialog` sites (kept to avoid duplicate dialogs)
- Rewiring unused `AdmissionsConfirmDialog` or student-journey `StudentConfirmDialog`
- Autosave / `beforeunload` guards (left unchanged)
- Full E2E matrix per module against live backends
