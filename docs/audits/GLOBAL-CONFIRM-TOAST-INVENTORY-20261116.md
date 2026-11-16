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
| Admissions / Lead CRM / Applications | Partial | Existing `AdmissionsConfirmDialog` reused; **not all Save/Update wired to IssmConfirm** | Via protected layout provider |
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

## Explicitly unimplemented (follow-up)

- Migrating every Admissions/Placement/HR/Attendance mutation to `IssmConfirm`
- Replacing every existing Academic/Admissions confirm instance (intentionally retained to avoid duplicate dialogs)
- Autosave flows (left unchanged)
- Full E2E matrix per module against live backends
