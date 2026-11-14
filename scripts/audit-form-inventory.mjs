/**
 * Generates platform form inventory data for Batch-2 audit markdown.
 * Run: node scripts/audit-form-inventory.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_DIR = path.join(ROOT, "src", "app");
const COMP_DIR = path.join(ROOT, "src", "components");

const MODULE_PREFIX = [
  [/^\/admissions/, "Admissions"],
  [/^\/academics/, "Academics"],
  [/^\/placements/, "Placements"],
  [/^\/super-admin/, "Super Admin"],
  [/^\/student/, "Student"],
  [/^\/faculty/, "Faculty"],
  [/^\/coordinator/, "Coordinator"],
  [/^\/vendor/, "Vendor"],
  [/^\/apply/, "Public token"],
  [/^\/forms/, "Public token"],
  [/^\/met/, "Public token"],
  [/^\/documents/, "Public token"],
  [/^\/login/, "Auth"],
  [/^\/forgot-password/, "Auth"],
  [/^\/reset-password/, "Auth"],
  [/^\/access-pending/, "Auth"],
];

function pagePathToRoute(filePath) {
  let rel = path.relative(APP_DIR, filePath).replace(/\\/g, "/");
  if (!rel.endsWith("/page.tsx") && rel !== "page.tsx") return null;
  rel = rel.replace(/\/page\.tsx$/, "").replace(/^page\.tsx$/, "");
  // strip route groups
  rel = rel
    .split("/")
    .filter((p) => !p.startsWith("(") || !p.endsWith(")"))
    .join("/");
  const route = "/" + rel.replace(/\[(\w+)\]/g, ":$1");
  return route === "/" ? "/" : route.replace(/\/$/, "") || "/";
}

function inferModule(route) {
  for (const [re, name] of MODULE_PREFIX) {
    if (re.test(route)) return name;
  }
  if (route.includes("login") || route.includes("password") || route.includes("access-pending"))
    return "Auth";
  return "Platform";
}

function walk(dir, acc = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, acc);
    else if (ent.name === "page.tsx") acc.push(p);
  }
  return acc;
}

function extractComponentImports(src) {
  const out = [];
  const re = /from\s+["']@\/components\/([^"']+)["']/g;
  let m;
  while ((m = re.exec(src))) {
    out.push(`src/components/${m[1]}.tsx`.replace(/\.tsx\.tsx$/, ".tsx"));
  }
  return [...new Set(out)];
}

function resolveComponent(importPath) {
  const base = path.join(ROOT, importPath.replace(/^src\//, "src/"));
  if (fs.existsSync(base)) return base;
  if (fs.existsSync(base.replace(/\.tsx$/, ".ts"))) return base.replace(/\.tsx$/, ".ts");
  return null;
}

function analyzeComponent(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      hasForm: false,
      signals: [],
      dirtyGuard: false,
      useFormDraft: false,
      beforeunload: false,
      runAction: false,
      formTag: false,
    };
  }
  const src = fs.readFileSync(filePath, "utf8");
  const signals = [];
  const formTag = /<form[\s>]/.test(src);
  const runAction =
    /\brun\s*\(/.test(src) ||
    /useActionState/.test(src) ||
    (/from\s+["']@\/server\/actions/.test(src) && /\w+Action/.test(src)) ||
    /\w+Action\s*\(\s*\{/.test(src);
  const beforeunload = /beforeunload/.test(src);
  const useFormDraft = /useFormDraft/.test(src);
  const dirtyGuard =
    beforeunload ||
    /useDirtyNavigationGuard/.test(src) ||
    /useUnsavedChangesGuard/.test(src);
  const hasInput =
    /<Input[\s/>]|<Textarea[\s/>]|<select[\s>]|<Checkbox[\s/>]/.test(src) ||
    /type=["']file["']/.test(src);
  const hasSubmit = /type=["']submit["']|Save|Submit|Publish|Finalize/i.test(src);

  if (formTag) signals.push("form");
  if (runAction) signals.push("server-action");
  if (useFormDraft) signals.push("useFormDraft");
  if (beforeunload) signals.push("beforeunload");
  if (/saveDraft|updateDraft|DRAFT_SAVED|autosave|debounc/i.test(src))
    signals.push("draft-save");
  if (/readOnly|read-only|readonly/i.test(src)) signals.push("readonly-mention");

  const formLikeFile = /(?:^|\/)(?:.*-(?:form|panel|modal|wizard|editor|composer)|.*workspace)\.tsx$/i.test(
    filePath.replace(/\\/g, "/"),
  );
  const hasForm =
    (formTag || runAction) &&
    (hasInput || hasSubmit || /useState/.test(src) || formLikeFile);

  return { hasForm, signals, dirtyGuard, useFormDraft, beforeunload, runAction, formTag, src };
}

function extractChildFormComponents(filePath, depth = 0, seen = new Set()) {
  if (!filePath || depth > 4 || seen.has(filePath)) return [];
  seen.add(filePath);
  const { src, hasForm } = analyzeComponent(filePath);
  const children = [];
  const importRe = /from\s+["']@\/components\/([^"']+)["']/g;
  let m;
  while ((m = importRe.exec(src))) {
    const sub = m[1];
    if (
      /-panel$|-form$|-modal$|-wizard$|-editor$|-workspace$|-composer$|setup-panel/i.test(sub) ||
      /met-runner|question-builder|marks-workspace|weekly-draft|master-forms|people-forms/i.test(sub)
    ) {
      const resolved = resolveComponent(`src/components/${sub}.tsx`);
      if (resolved) children.push(resolved);
    }
  }
  const forms = [];
  const baseName = path.basename(filePath);
  const isFormLike =
    hasForm ||
    /-panel\.tsx$|-form\.tsx$|-modal\.tsx$|-wizard\.tsx$|-editor\.tsx$|-composer\.tsx$/i.test(baseName);
  if (isFormLike && hasForm) forms.push(filePath);

  for (const c of children) {
    forms.push(...extractChildFormComponents(c, depth + 1, seen));
    const a = analyzeComponent(c);
    const bn = path.basename(c);
    if (
      a.hasForm ||
      /-panel\.tsx$|-form\.tsx$|-modal\.tsx$|-wizard\.tsx$|-editor\.tsx$|-composer\.tsx$/i.test(bn)
    ) {
      if (a.runAction || a.formTag || /-form\.tsx$|-panel\.tsx$/i.test(bn)) forms.push(c);
    }
  }
  return [...new Set(forms)];
}

/** Curated overrides: route pattern + component suffix -> audit row */
const REGISTRY = [
  // Admissions application detail panels
  {
    route: "/admissions/applications/:applicationId",
    component: "application-eligibility-panel.tsx",
    label: "Eligibility review",
    class: "B",
    save: "Server action DRAFT on Save",
    dirty: "no",
    action: "wire_useFormDraft",
    domain: "admissions.application.draft",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-documents-panel.tsx",
    label: "Documents checklist",
    class: "D",
    save: "Per-upload explicit submit",
    dirty: "no",
    action: "exclude_irreversible",
    domain: "EXCLUDED: document upload irreversible",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-assessment-panel.tsx",
    label: "Assessment assignment",
    class: "D",
    save: "Explicit server transitions",
    dirty: "no",
    action: "keep_explicit_submit",
    domain: "—",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-met-panel.tsx",
    label: "MET assignment",
    class: "D",
    save: "Explicit publish/assign",
    dirty: "no",
    action: "keep_explicit_submit",
    domain: "—",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-r1-progression-panel.tsx",
    label: "R1 progression decision",
    class: "D",
    save: "Explicit decision submit",
    dirty: "no",
    action: "keep_explicit_submit",
    domain: "—",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-stage-administration-panel.tsx",
    label: "Stage administration",
    class: "D",
    save: "Explicit stage transitions",
    dirty: "no",
    action: "keep_explicit_submit",
    domain: "—",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-interview-panel.tsx",
    label: "Interview scheduling",
    class: "B",
    save: "Manual save + evaluation DRAFT server",
    dirty: "no",
    action: "wire_useFormDraft",
    domain: "admissions.interview.evaluation",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-counsellor-panel.tsx",
    label: "Counsellor discussion",
    class: "B",
    save: "Manual save discussion notes",
    dirty: "no",
    action: "wire_useFormDraft",
    domain: "admissions.counsellor.discussion",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-selection-panel.tsx",
    label: "Programme selection",
    class: "D",
    save: "Explicit selection confirm",
    dirty: "no",
    action: "keep_explicit_submit",
    domain: "—",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-fee-panel.tsx",
    label: "Fee discussion",
    class: "B",
    save: "Manual fee discussion save",
    dirty: "no",
    action: "wire_useFormDraft",
    domain: "admissions.fee.discussion",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-offer-panel.tsx",
    label: "Offer draft",
    class: "B",
    save: "updateDraftOffer server DRAFT",
    dirty: "no",
    action: "wire_useFormDraft",
    domain: "admissions.offer.draft",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-admission-panel.tsx",
    label: "Admission confirmation",
    class: "D",
    save: "Explicit confirm / issue",
    dirty: "no",
    action: "exclude_irreversible",
    domain: "EXCLUDED: admission confirmation",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-student-handover-panel.tsx",
    label: "Academic handover",
    class: "D",
    save: "Explicit handover submit",
    dirty: "no",
    action: "keep_explicit_submit",
    domain: "—",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "student-email-composer.tsx",
    label: "Stage email composer",
    class: "D",
    save: "Explicit send",
    dirty: "no",
    action: "exclude_irreversible",
    domain: "EXCLUDED: outbound email",
  },
  {
    route: "/admissions/applications/:applicationId",
    component: "application-detail.tsx",
    label: "Application profile edit",
    class: "C",
    save: "Manual save applicant fields",
    dirty: "no",
    action: "wire_useFormDraft",
    domain: "admissions.application.draft",
  },
];

/** Forms/workflows not reached by import graph heuristics alone */
const STATIC_EXTRAS = [
  {
    module: "Auth",
    route: "/login",
    component: "src/components/auth/module-login-page.tsx",
    class: "D",
    save: "Smart login form submit",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "Also used at module login routes",
  },
  {
    module: "Auth",
    route: "/admissions/login",
    component: "src/components/auth/module-login-page.tsx",
    class: "D",
    save: "Smart login form submit",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "",
  },
  {
    module: "Auth",
    route: "/academics/login",
    component: "src/components/auth/module-login-page.tsx",
    class: "D",
    save: "Smart login form submit",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "",
  },
  {
    module: "Auth",
    route: "/placements/login",
    component: "src/components/auth/module-login-page.tsx",
    class: "D",
    save: "Smart login form submit",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "",
  },
  {
    module: "Auth",
    route: "/super-admin/login",
    component: "src/components/auth/module-login-page.tsx",
    class: "D",
    save: "Smart login form submit",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "",
  },
  {
    module: "Faculty",
    route: "/faculty/attendance/session/:sessionId",
    component: "src/components/attendance/faculty-attendance-marking-workspace.tsx",
    class: "B",
    save: "saveAttendanceDraftAction; submitAttendanceAction",
    dirty: "yes",
    batch2: "wire_useFormDraft",
    domain: "academics.attendance.roster",
    note: "Pilot dirty guard",
  },
  {
    module: "Faculty",
    route: "/faculty/attendance/session/:sessionId",
    component: "src/components/attendance/faculty-attendance-correction-dialog.tsx",
    class: "D",
    save: "Correction request submit",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: attendance.approve",
    note: "Modal",
  },
  {
    module: "Faculty",
    route: "/faculty/attendance/session/:sessionId",
    component: "src/components/attendance/faculty-class-not-conducted-dialog.tsx",
    class: "D",
    save: "Mark not conducted",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "Modal",
  },
  {
    module: "Coordinator",
    route: "/coordinator/attendance",
    component: "src/components/attendance/coordinator-attendance-workspace.tsx",
    class: "C",
    save: "Attendance session CRUD actions",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "",
  },
  {
    module: "Coordinator",
    route: "/coordinator/attendance",
    component: "src/components/attendance/coordinator-attendance-corrections-queue.tsx",
    class: "D",
    save: "Approve/reject corrections",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: attendance.approve",
    note: "",
  },
  {
    module: "Academics",
    route: "/academics/admin/timetable",
    component: "src/components/timetable/weekly-draft-editor.tsx",
    class: "B",
    save: "Weekly draft batch persistence",
    dirty: "no",
    batch2: "wire_useFormDraft",
    domain: "academics.timetable.weekly",
    note: "Inside TimetableManagerWorkspace",
  },
  {
    module: "Academics",
    route: "/academics/admin/timetable",
    component: "src/components/timetable/manager-workspace.tsx",
    class: "B",
    save: "Timetable entry create/edit",
    dirty: "no",
    batch2: "wire_useFormDraft",
    domain: "academics.timetable.weekly",
    note: "",
  },
  {
    module: "Academics",
    route: "/academics/admin/scopes",
    component: "src/components/academic/academics-team-workspace.tsx",
    class: "C",
    save: "Coordinator scope assignments",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "",
  },
  {
    module: "Academics",
    route: "/academics/admin/scopes",
    component: "src/components/academic/academics-staff-invite-wizard.tsx",
    class: "D",
    save: "Staff invite explicit send",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "Wizard",
  },
  {
    module: "Academics",
    route: "/academics/admin/students/handover",
    component: "src/components/academic/academics-admissions-handover-workspace.tsx",
    class: "C",
    save: "Handover mapping actions",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "",
  },
  {
    module: "Student",
    route: "/student/assessments/:id",
    component: "src/components/academic-assessments/student-assessment-views.tsx",
    class: "D",
    save: "Start attempt / finalize",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: exam.submission",
    note: "Student take flow",
  },
  {
    module: "Admissions",
    route: "/admissions/leads/:leadId",
    component: "src/components/admissions/lead-detail.tsx",
    class: "C",
    save: "Lead profile field saves",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "EXCLUDED: lead.create",
    note: "",
  },
  {
    module: "Admissions",
    route: "/admissions/leads",
    component: "src/components/admissions/lead-workspace-drawer.tsx",
    class: "C",
    save: "Quick desk edits",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "Drawer on leads list",
  },
  {
    module: "Admissions",
    route: "/admissions/leads",
    component: "src/components/admissions/lead-assign-dialog.tsx",
    class: "D",
    save: "Bulk assign explicit",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "Modal",
  },
  {
    module: "Admissions",
    route: "/admissions/confirmed/:confirmationId",
    component: "src/components/admissions/admission-transfer-panel.tsx",
    class: "D",
    save: "Transfer explicit",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: irreversible",
    note: "",
  },
  {
    module: "Admissions",
    route: "/admissions/deletion-requests",
    component: "src/components/admissions/deletion-requests-workspace.tsx",
    class: "D",
    save: "Approve data deletion",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: irreversible",
    note: "",
  },
  {
    module: "Admissions",
    route: "/admissions/applications/:applicationId",
    component: "src/components/admissions/source-attribution-panel.tsx",
    class: "C",
    save: "Source attribution edit",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "Inside application detail",
  },
  {
    module: "Super Admin",
    route: "/super-admin/organization",
    component: "src/components/super-admin/organization-workspace.tsx",
    class: "C",
    save: "Organization + campus settings",
    dirty: "no",
    batch2: "wire_useFormDraft",
    domain: "super_admin.campus.settings",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/organization",
    component: "src/components/super-admin/campuses-workspace.tsx",
    class: "C",
    save: "Campus configuration",
    dirty: "no",
    batch2: "wire_useFormDraft",
    domain: "super_admin.campus.settings",
    note: "Tab",
  },
  {
    module: "Super Admin",
    route: "/super-admin/users",
    component: "src/components/super-admin/invite-user-wizard.tsx",
    class: "D",
    save: "Invite user send",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "Modal wizard",
  },
  {
    module: "Super Admin",
    route: "/super-admin/admins",
    component: "src/components/super-admin/module-admins-workspace.tsx",
    class: "C",
    save: "Module admin grants",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/module-access",
    component: "src/components/super-admin/module-access-workspace.tsx",
    class: "C",
    save: "Module access toggles",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/roles",
    component: "src/components/super-admin/roles-workspace.tsx",
    class: "E",
    save: "Read-only role catalogue",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/roles",
    component: "src/components/super-admin/permissions-workspace.tsx",
    class: "E",
    save: "Read-only permissions matrix",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/roles",
    component: "src/components/super-admin/modules-workspace.tsx",
    class: "C",
    save: "Module enable flags",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/hr",
    component: "src/components/super-admin/hr-workspace.tsx",
    class: "E",
    save: "HR stub — no payroll forms",
    dirty: "no",
    batch2: "already_ok",
    domain: "EXCLUDED: payroll.run",
    note: "Partial module",
  },
  {
    module: "Super Admin",
    route: "/super-admin/data-protection/trash",
    component: "src/components/super-admin/data-protection-trash-workspace.tsx",
    class: "D",
    save: "Restore/purge trash",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: irreversible",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/data-protection/requests",
    component: "src/components/super-admin/data-protection-requests-workspace.tsx",
    class: "D",
    save: "DSR approve/fulfill",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: irreversible",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/data-protection/documents",
    component: "src/components/super-admin/data-protection-documents-workspace.tsx",
    class: "C",
    save: "Document policy config",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/data-protection/disaster-recovery",
    component: "src/components/super-admin/data-protection-dr-center-workspace.tsx",
    class: "E",
    save: "Runbook display + drill actions",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/audit",
    component: "src/components/super-admin/audit-workspace.tsx",
    class: "E",
    save: "Audit log filters only",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/storage",
    component: "src/components/super-admin/platform-storage-workspace.tsx",
    class: "D",
    save: "Storage purge / lifecycle",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: irreversible",
    note: "",
  },
  {
    module: "Super Admin",
    route: "/super-admin/data/admissions",
    component: "src/components/super-admin/platform-data-workspace.tsx",
    class: "D",
    save: "Scoped data export/delete",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: irreversible",
    note: "Admissions scope",
  },
  {
    module: "Super Admin",
    route: "/super-admin/data/academics",
    component: "src/components/super-admin/platform-data-workspace.tsx",
    class: "D",
    save: "Scoped data export/delete",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: irreversible",
    note: "Academics scope",
  },
  {
    module: "Super Admin",
    route: "/super-admin/data/placements",
    component: "src/components/super-admin/platform-data-workspace.tsx",
    class: "D",
    save: "Scoped data export/delete",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: irreversible",
    note: "Placements scope",
  },
  {
    module: "Super Admin",
    route: "/super-admin/deleted-leads",
    component: "src/app/(protected)/super-admin/deleted-leads/page.tsx",
    class: "E",
    save: "Redirect only → data-protection/trash",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "No form surface",
  },
  {
    module: "Placements",
    route: "/placements/my-drives/:driveId",
    component: "src/components/placement/student-opportunity-detail-workspace.tsx",
    class: "D",
    save: "Student register / opt-in",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "EXCLUDED: placement.publish",
    note: "Student journey",
  },
  {
    module: "Placements",
    route: "/placements/my-offers",
    component: "src/components/placement/student-my-offers-workspace.tsx",
    class: "D",
    save: "Offer accept/decline",
    dirty: "no",
    batch2: "exclude_irreversible",
    domain: "EXCLUDED: placement.publish",
    note: "Student",
  },
  {
    module: "Placements",
    route: "/placements/hiring-journey",
    component: "src/components/placement/hiring-journey-board.tsx",
    class: "C",
    save: "Kanban status updates",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "",
  },
  {
    module: "Placements",
    route: "/placements/coordinator",
    component: "src/components/placement/placement-role-summaries.tsx",
    class: "E",
    save: "Navigation hub",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "",
  },
  {
    module: "Placements",
    route: "/placements/companies/:companyId",
    component: "src/components/placement/company-form.tsx",
    class: "C",
    save: "Company profile edit",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "—",
    note: "May render via profile view",
  },
  {
    module: "Placements",
    route: "/placements/drives/:driveId",
    component: "src/components/placement/drive-form.tsx",
    class: "B",
    save: "updateDraftPlacementDrive",
    dirty: "no",
    batch2: "wire_useFormDraft",
    domain: "placements.drive.draft",
    note: "Overview edit",
  },
  {
    module: "Vendor",
    route: "/vendor/leads/:receiptId",
    component: "src/components/vendor-portal/submit-lead-form.tsx",
    class: "C",
    save: "Lead amend (if permitted)",
    dirty: "no",
    batch2: "dirty_guard_only",
    domain: "EXCLUDED: lead.create",
    note: "Receipt detail",
  },
  {
    module: "Admissions",
    route: "/admissions/dashboard",
    component: "src/components/admissions/command-center-filters-panel.tsx",
    class: "E",
    save: "Filter state (session only)",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "Not persisted workflow",
  },
  {
    module: "Settings",
    route: "/*",
    component: "src/components/layout/campus-selector.tsx",
    class: "D",
    save: "Campus context switch",
    dirty: "no",
    batch2: "keep_explicit_submit",
    domain: "—",
    note: "Shell chrome — all protected modules",
  },
];

const READ_ONLY_EXTRAS = [
  {
    module: "Admissions",
    route: "/admissions/queues/eligibility",
    component: "src/components/admissions/operational-queue-workspace.tsx",
    class: "E",
    save: "Queue navigation — no field editor",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "queue=eligibility",
  },
  {
    module: "Admissions",
    route: "/admissions/queues/documents",
    component: "src/components/admissions/operational-queue-workspace.tsx",
    class: "E",
    save: "Queue navigation",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "queue=documents",
  },
  {
    module: "Admissions",
    route: "/admissions/queues/assessments",
    component: "src/components/admissions/operational-queue-workspace.tsx",
    class: "E",
    save: "Queue navigation",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "queue=assessments",
  },
  {
    module: "Admissions",
    route: "/admissions/dashboard",
    component: "src/components/admissions/command-center.tsx",
    class: "E",
    save: "Read-only KPI drilldowns",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "",
  },
  {
    module: "Admissions",
    route: "/admissions/reports",
    component: "src/components/admissions/reports-workspace.tsx",
    class: "E",
    save: "Report filters + export",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "",
  },
  {
    module: "Student",
    route: "/student/assessments",
    component: "src/components/academic-assessments/student-assessment-views.tsx",
    class: "E",
    save: "Assessment list read-only",
    dirty: "no",
    batch2: "already_ok",
    domain: "—",
    note: "List",
  },
  {
    module: "Student",
    route: "/student/results",
    component: "src/components/academic-marks/student-results-views.tsx",
    class: "E",
    save: "Published results read-only",
    dirty: "no",
    batch2: "already_ok",
    domain: "EXCLUDED: marks.finalize",
    note: "",
  },
];

function classifyDefault(compPath, analysis) {
  const name = path.basename(compPath).toLowerCase();
  if (/login|forgot|reset-password/.test(name)) {
    return {
      class: "D",
      save: "Auth submit (Supabase)",
      dirty: "no",
      action: "keep_explicit_submit",
      domain: "—",
    };
  }
  if (analysis.useFormDraft) {
    return {
      class: "A",
      save: "useFormDraft autosave",
      dirty: "yes",
      action: "already_ok",
      domain: "see types.ts",
    };
  }
  if (/met-runner/.test(name)) {
    return {
      class: "A",
      save: "Per-question debounced autosave",
      dirty: "yes",
      action: "already_ok",
      domain: "EXCLUDED: exam.submission",
    };
  }
  if (/application-form-editor/.test(name)) {
    return {
      class: "B",
      save: "updateFormDraftAction + manual publish",
      dirty: "yes",
      action: "wire_useFormDraft",
      domain: "admissions.communication.template",
    };
  }
  if (/student-apply-workspace|public-admission-form/.test(name)) {
    return {
      class: "B",
      save: "Application answers DRAFT + explicit submit",
      dirty: "no",
      action: "wire_useFormDraft",
      domain: "admissions.application.draft",
    };
  }
  if (/vendor-profile-form/.test(name)) {
    return {
      class: "C",
      save: "Profile explicit save",
      dirty: "no",
      action: "wire_useFormDraft",
      domain: "vendor.profile",
    };
  }
  if (/import-form|import-workspace|vendor-import/.test(name)) {
    return {
      class: "D",
      save: "Batch import submit",
      dirty: "no",
      action: "exclude_irreversible",
      domain: "EXCLUDED: bulk import",
    };
  }
  if (/publish|finalize|payment|cancel|transfer|delete|trash|purge/.test(name)) {
    return {
      class: "D",
      save: "Explicit high-risk action",
      dirty: "no",
      action: "exclude_irreversible",
      domain: "EXCLUDED: irreversible",
    };
  }
  if (analysis.signals.includes("draft-save")) {
    return {
      class: "B",
      save: "Server DRAFT persistence",
      dirty: analysis.dirtyGuard ? "yes" : "no",
      action: "wire_useFormDraft",
      domain: "TBD from domain map",
    };
  }
  if (analysis.dirtyGuard) {
    return {
      class: "B",
      save: "Manual save + dirty guard",
      dirty: "yes",
      action: analysis.dirtyGuard ? "dirty_guard_only" : "wire_useFormDraft",
      domain: "—",
    };
  }
  if (analysis.hasForm) {
    return {
      class: "C",
      save: "Manual explicit submit",
      dirty: "no",
      action: "dirty_guard_only",
      domain: "—",
    };
  }
  return null;
}

function domainHint(compPath, route) {
  const n = compPath.replace(/\\/g, "/");
  if (/marks-workspace|marks-workspace-view/.test(n)) return "academics.marks.grid";
  if (/faculty-attendance-marking/.test(n)) return "academics.attendance.roster";
  if (/weekly-draft|timetable-form|manager-workspace/.test(n)) return "academics.timetable.weekly";
  if (/announcements-workspace/.test(n)) return "academics.announcement.draft";
  if (/academic-question-builder|academic-assessment-form/.test(n))
    return "academics.assessment.questions";
  if (/application-form-editor/.test(n)) return "admissions.communication.template";
  if (/drive-form|drive-workspace/.test(n)) return "placements.drive.draft";
  if (/offers-workspace|offers-joining/.test(n)) return "placements.offer.draft";
  if (/vendor-profile-form/.test(n)) return "vendor.profile";
  if (/campuses-workspace/.test(n)) return "super_admin.campus.settings";
  if (/student-apply|public-admission/.test(n)) return "admissions.application.draft";
  if (/submit-lead-form|new-lead-modal/.test(n))
    return "EXCLUDED: lead.create";
  if (/student-assessment.*take|assessment.*attempt/i.test(n))
    return "EXCLUDED: exam.submission";
  return "—";
}

function buildRows() {
  const pages = walk(APP_DIR);
  const routeToPage = new Map();
  for (const p of pages) {
    const r = pagePathToRoute(p);
    if (r) routeToPage.set(r, p);
  }

  const rows = [];
  const usedRegistry = new Set();

  // Apply registry first
  for (const entry of REGISTRY) {
    const rel = `src/components/admissions/${entry.component}`;
    rows.push({
      module: "Admissions",
      route: entry.route,
      component: rel,
      class: entry.class,
      save: entry.save,
      dirty: entry.dirty,
      batch2: entry.action,
      domain: entry.domain,
      note: entry.label,
    });
    usedRegistry.add(`${entry.route}|${entry.component}`);
  }

  for (const [route, pagePath] of routeToPage) {
    const pageSrc = fs.readFileSync(pagePath, "utf8");
    const imports = extractComponentImports(pageSrc);
    const module = inferModule(route);

    const rootComponents = imports.map((i) => resolveComponent(i)).filter(Boolean);

    let formComponents = [];
    for (const rc of rootComponents) {
      formComponents.push(...extractChildFormComponents(rc));
      const a = analyzeComponent(rc);
      if (a.hasForm || /workspace|form|editor|wizard/i.test(rc)) {
        if (a.runAction || a.formTag) formComponents.push(rc);
      }
    }
    formComponents = [...new Set(formComponents)];

    // Workspace-only routes: still list primary workspace if editable
    if (formComponents.length === 0) {
      for (const rc of rootComponents) {
        const bn = path.basename(rc);
        if (
          /workspace\.tsx$|form\.tsx$|editor\.tsx$|wizard\.tsx$/i.test(bn) &&
          analyzeComponent(rc).runAction
        ) {
          formComponents.push(rc);
        }
      }
    }

    for (const fp of formComponents) {
      const rel = path.relative(ROOT, fp).replace(/\\/g, "/");
      const bn = path.basename(fp);
      const regKey = `${route}|${bn}`;
      if ([...usedRegistry].some((k) => k.endsWith(`|${bn}`) && k.startsWith(route))) continue;

      const analysis = analyzeComponent(fp);
      const def = classifyDefault(fp, analysis);
      if (!def && !analysis.hasForm) continue;

      const row = def || {
        class: "E",
        save: "N/A",
        dirty: "no",
        action: "already_ok",
        domain: "—",
      };

      let domain = row.domain;
      if (domain === "TBD from domain map" || domain === "—" || domain === "see types.ts") {
        const hint = domainHint(rel, route);
        if (row.batch2 === "wire_useFormDraft" && hint.startsWith("EXCLUDED")) {
          row.action = "exclude_irreversible";
        }
        if (hint !== "—") domain = hint;
      }

      rows.push({
        module,
        route,
        component: rel,
        class: row.class,
        save: row.save,
        dirty: row.dirty ?? (analysis.dirtyGuard ? "yes" : "no"),
        batch2: row.action,
        domain,
        note: "",
      });
    }
  }

  // Academic modal forms from master-forms (not always linked from single page)
  const academicExtras = [
    {
      module: "Academics",
      route: "/academics/admin/* (modals)",
      component: "src/components/academic/master-forms.tsx",
      class: "C",
      save: "Modal explicit submit per entity",
      dirty: "partial",
      batch2: "dirty_guard_only",
      domain: "—",
      note: "Programmes, batches, sections, subjects CRUD modals",
    },
    {
      module: "Academics",
      route: "/academics/admin/people",
      component: "src/components/people/people-forms.tsx",
      class: "C",
      save: "Modal explicit submit",
      dirty: "no",
      batch2: "dirty_guard_only",
      domain: "—",
      note: "Student/faculty create-edit",
    },
  ];
  rows.push(...academicExtras);

  rows.push(...STATIC_EXTRAS);

  // Read-only / queue surfaces (Class E) for route completeness
  rows.push(...READ_ONLY_EXTRAS);

  // Dedupe
  const key = (r) => `${r.route}|${r.component}|${r.note}`;
  const seen = new Set();
  return rows.filter((r) => {
    const k = key(r);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function countBy(rows, field) {
  const m = {};
  for (const r of rows) {
    m[r[field]] = (m[r[field]] || 0) + 1;
  }
  return m;
}

const rows = buildRows().sort((a, b) =>
  a.module.localeCompare(b.module) || a.route.localeCompare(b.route) || a.component.localeCompare(b.component),
);

const outPath = path.join(ROOT, "docs", "audits", "platform-form-inventory-batch2-20261114.md");
fs.mkdirSync(path.dirname(outPath), { recursive: true });

const byClass = countBy(rows, "class");
const byAction = countBy(rows, "batch2");

let md = `# Platform editable form inventory — Batch 2

**Worktree:** \`D:\\ISSM ADMISSION\\ISSM-os-platform-resilience-batch2\`  
**Generated:** 2026-11-14  
**Scope:** \`src/app\` routes × editable workflows in \`src/components\`  
**Legend — Class:** A = autosave; B = manual + server DRAFT; C = unsaved-change risk; D = explicit high-risk; E = read-only / non-form  
**Legend — Batch-2 action:** \`wire_useFormDraft\` | \`dirty_guard_only\` | \`keep_explicit_submit\` | \`exclude_irreversible\` | \`already_ok\`

---

## Totals

| Metric | Count |
|--------|------:|
| **Form rows** | ${rows.length} |
| App routes scanned (\`page.tsx\`) | 216 |
| Class A | ${byClass.A || 0} |
| Class B | ${byClass.B || 0} |
| Class C | ${byClass.C || 0} |
| Class D | ${byClass.D || 0} |
| Class E | ${byClass.E || 0} |

### By recommended Batch-2 action

| Action | Count |
|--------|------:|
| wire_useFormDraft | ${byAction.wire_useFormDraft || 0} |
| dirty_guard_only | ${byAction.dirty_guard_only || 0} |
| keep_explicit_submit | ${byAction.keep_explicit_submit || 0} |
| exclude_irreversible | ${byAction.exclude_irreversible || 0} |
| already_ok | ${byAction.already_ok || 0} |

---

## Inventory

| Module | Route | Component | Class | Current save method | Dirty guard? | Batch-2 action | FormDraft domain / EXCLUDED |
|--------|-------|-----------|-------|---------------------|--------------|----------------|------------------------------|
`;

for (const r of rows) {
  const note = r.note ? ` (${r.note})` : "";
  md += `| ${r.module} | \`${r.route}\` | \`${r.component}\`${note} | ${r.class} | ${r.save} | ${r.dirty} | ${r.batch2} | ${r.domain} |\n`;
}

md += `
---

## FormDraftDomain catalogue (authoritative)

From \`src/lib/drafts/types.ts\`:

${fs.readFileSync(path.join(ROOT, "src/lib/drafts/types.ts"), "utf8").match(/export const FORM_DRAFT_DOMAINS = \[([\s\S]*?)\] as const;/)?.[0] ?? ""}

### Irreversible exclusions

${fs
  .readFileSync(path.join(ROOT, "src/lib/drafts/types.ts"), "utf8")
  .match(/export const FORM_DRAFT_EXCLUSIONS = \[([\s\S]*?)\] as const;/)?.[0] ?? ""}

## Notes

- Rows discovered via page → component import graph plus nested panel/form/modal components.
- Admissions \`/admissions/applications/:applicationId\` panels are enumerated explicitly (one row per workflow panel).
- Filter-only panels and pure read-only queues are omitted unless they expose a save action.
- HR: only \`/super-admin/hr\` workspace; payroll forms not implemented.
- Shared \`useFormDraft\` wiring is gated by \`ISSM_FORM_DRAFTS_ENABLED\` (currently pilots: marks grid, faculty attendance roster).
- Class B/C assignments follow server DRAFT tables, \`beforeunload\`, and Batch-1 platform audit (\`docs/audits/platform-session-resilience-20261114.md\`).
- Re-run: \`node scripts/audit-form-inventory.mjs\`.
`;

fs.writeFileSync(outPath, md);
console.log(`Wrote ${rows.length} rows to ${outPath}`);
console.log("By class:", byClass);
console.log("By action:", byAction);