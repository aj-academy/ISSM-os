# Track C mobile coverage

Desktop tables stay in place at `min-width: 1025px`. Below that width, priority operational lists use cards. Other wide tables scroll inside `min-w-0 max-w-full` containers. Track B classes (`.issm-table-scroll`, `.issm-stack`, `.issm-touch`) are not on this branch.

Manual checks at 320, 360, 390, 430, 768, 1024, and 1440 are **NOT_TESTED** on a device or browser.

| Route | Mobile treatment | Device check |
| --- | --- | --- |
| `/vendor/login` | Full-width sign-in control on the existing login card | NOT_TESTED |
| `/vendor/forgot-password` | Full-width reset control | NOT_TESTED |
| `/vendor/dashboard` | Wrapping period filter, stacked KPIs, truncating recent rows | NOT_TESTED |
| `/vendor/leads` | Stacked filters; cards below 1025px; desktop table kept | NOT_TESTED |
| `/vendor/leads/new` | Single-column form, 44px submit | NOT_TESTED |
| `/vendor/leads/[receiptId]` | Stacked detail fields | NOT_TESTED |
| `/vendor/import` | Full-width file field, 44px upload | NOT_TESTED |
| `/vendor/reports` | Same period filter and KPI grid as the dashboard | NOT_TESTED |
| `/vendor/profile` | Stacked organisation fields | NOT_TESTED |
| Vendor shell | Wrapping nav, 44px links, no overlay drawer | NOT_TESTED |
| `/admissions/login` | Shared module login card (shell CSS is Track B) | NOT_TESTED |
| `/admissions` and `/admissions/dashboard` | Command center funnel no longer forces 16rem cards | NOT_TESTED |
| `/admissions/leads` | Call, email, and WhatsApp targets grow to 44px below 1025px | NOT_TESTED |
| `/admissions/leads/[leadId]` | Quick actions are 44px below 1025px; desktop height unchanged | NOT_TESTED |
| `/admissions/applications` | Scope filters stack; cards below 1025px; desktop table kept | NOT_TESTED |
| `/admissions/counselling` | Filters stack; cards below 1025px; desktop table kept | NOT_TESTED |
| `/admissions/interviews` | Filters stack; cards below 1025px; desktop table kept | NOT_TESTED |
| `/admissions/confirmed` | Search and filters stack; cards below 1025px; desktop table kept | NOT_TESTED |
| `/admissions/offers` | Search no longer forces 16rem on a narrow row | NOT_TESTED |
| `/admissions/fees` and `/admissions/selected` | University and search fields stack | NOT_TESTED |
| `/admissions/calls` | Date and counsellor controls can shrink; multi-select stays on screen | NOT_TESTED |
| `/admissions/team` | Search field stacks | NOT_TESTED |
| `/admissions/integrations/**` | Connection fields go full width below `sm` | NOT_TESTED |
| Application lifecycle stepper | Horizontal scroll contained; stage buttons are 44px below 1025px | NOT_TESTED |
| Other admissions list tables | `AdmissionsDataTable` scrolls inside the page instead of widening it | NOT_TESTED |
| `/placements/login` | Shared module login card | NOT_TESTED |
| `/placements/drives` | Cards below 1025px with the same row actions; desktop table kept | NOT_TESTED |
| Other placement `PlacementTable` lists | Scroll contained below 1025px; desktop overflow behaviour kept | NOT_TESTED |
| `/placements/team` and mentor assignment | Filter controls can shrink | NOT_TESTED |
| `/super-admin/login` | Shared module login card | NOT_TESTED |
| `/super-admin/users` | Cards through 1024px, including activate and deactivate | NOT_TESTED |
| `/super-admin/audit` | Cards through 1024px; date fields can shrink | NOT_TESTED |
| `/super-admin/roles`, `/modules`, `/permissions`, `/data` | Existing cards now cover 768–1024 as well as phones | NOT_TESTED |
| `/super-admin/campuses` | Editable cards below 1025px; desktop table kept | NOT_TESTED |
| Data protection and storage tables | Scroll contained below 1025px | NOT_TESTED |
| `/apply/[token]` | Page cannot widen the viewport; form actions are 44px below 1025px | NOT_TESTED |
| `/forms/[slug]` | Existing overflow clip plus `min-w-0` | NOT_TESTED |
| `/documents/[token]` and `/met/[token]` | Page cannot widen the viewport | NOT_TESTED |

Shared dependency: Placements and Super Admin navigation drawers remain Track B (`issm-app-shell.tsx`, `globals.css`). This branch does not add a second drawer.
