import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(resolve(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");
}

describe("Academics Notifications P0 contracts (static & security)", () => {
  const migration = read(
    "supabase/migrations/20261216180000_academics_notifications_cross_role_fix.sql",
  );

  it("enforces strict ALL-match assignment authorization rejecting mixed arrays", () => {
    expect(migration).toContain("create or replace function public.notification_caller_can_manage_assignments");
    expect(migration).toContain("where u.id is null");
    expect(migration).toContain("return v_matched = v_expected;");
    expect(migration).toContain("public.operational_scope_visible(fa.scope_id)");
    expect(migration).toContain("public.current_app_user_has_campus_access(s.campus_id)");
    expect(migration).toContain(
      "revoke all on function public.notification_caller_can_manage_assignments(uuid[]) from public, anon;",
    );
  });

  it("enforces published-only guard and deduplication for MARKS_PUBLISHED", () => {
    expect(migration).toContain("if p_event_key = 'MARKS_PUBLISHED' then");
    expect(migration).toContain("if v_published_at is null then");
    expect(migration).toContain("raise exception 'NOTIFICATION_SOURCE_NOT_PUBLISHED'");
    expect(migration).toContain("v_dedupe := 'marks-published:' || p_source_entity_id::text;");
    expect(migration).toContain("p_event_key <> 'MARKS_PUBLISHED'");
    expect(migration).toContain("or raw.kind = 'STUDENT'");

    const marksNotify = read("src/server/services/notifications/marks-notify.ts");
    expect(marksNotify).toContain("/academics/student/results/${input.assessmentId}");
  });

  it("routes Coordinators to Coordinator CTAs with campus & scope isolation on MARKS_SUBMITTED", () => {
    expect(migration).toContain("'/academics/coordinator/marks/' || p_source_entity_id::text");
    expect(migration).toContain("'/academics/admin/marks/' || p_source_entity_id::text");
    expect(migration).toContain("'/academics/coordinator/attendance'");
    expect(migration).toContain("from public.coordinator_scopes cs");
    expect(migration).toContain("from public.user_campus_access uca");
    expect(migration).toContain("r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')");
    expect(migration).toContain("if v_marks_status is distinct from 'SUBMITTED' then");
  });

  it("wires DOCUMENT_REQUESTED, DOCUMENT_VERIFIED, and DOCUMENT_REJECTED end-to-end", () => {
    expect(migration).toContain("'DOCUMENT_REQUESTED'");
    expect(migration).toContain("'DOCUMENT_VERIFIED'");
    expect(migration).toContain("'DOCUMENT_REJECTED'");
    expect(migration).toContain("academic_compliance_coordinator_can_review_student");
    expect(migration).toContain("v_cta := '/academics/student/documents';");
    expect(migration).toContain(":v' || v_sub_version::text");

    const notify = read("src/server/services/notifications/academics-notify.ts");
    expect(notify).toContain('"DOCUMENT_REQUESTED"');
    expect(notify).toContain('"DOCUMENT_VERIFIED"');
    expect(notify).toContain('"DOCUMENT_REJECTED"');

    const reqs = read("src/server/services/academic-document-compliance/requirements.ts");
    expect(reqs).toContain('eventKey: "DOCUMENT_REQUESTED"');

    const subs = read("src/server/services/academic-document-compliance/submissions.ts");
    expect(subs).toContain('eventKey: "DOCUMENT_VERIFIED"');
    expect(subs).toContain('eventKey: "DOCUMENT_REJECTED"');
  });

  it("keeps unapproved migrations out of production allowlist until Owner approval", () => {
    const allowlist = read("scripts/production-migration-allowlist.txt");
    expect(allowlist).not.toContain("20261216180000_academics_notifications_cross_role_fix.sql");
    expect(allowlist).not.toContain("20261216210000_academics_wide_notification_events.sql");
  });

  it("provides common Notification UI across all 5 Academics roles with date/time and live bell sync", () => {
    const shell = read("src/components/layout/dashboard-shell.tsx");
    expect(shell).toContain('const showNotifications = module === "ACADEMICS";');

    const adminPage = read("src/app/(protected)/academics/admin/notifications/page.tsx");
    expect(adminPage).toContain('"MODULE_ADMIN"');
    expect(adminPage).toContain('"GLOBAL_SUPER_ADMIN"');

    const inbox = read("src/components/notifications/notification-inbox.tsx");
    expect(inbox).toContain("formatDisplayDateTime");
    expect(inbox).toContain("notifyAcademicsBellChanged");
    expect(inbox).toContain("Mark all read");
    expect(inbox).toContain("Unread (");

    const bell = read("src/components/notifications/notification-bell.tsx");
    expect(bell).toContain("ACADEMICS_NOTIFICATIONS_UPDATED_EVENT");

    const reqs = read("src/server/services/academic-document-compliance/requirements.ts");
    const deactivateIdx = reqs.indexOf("deactivateAcademicDocumentRequirement");
    expect(reqs.slice(deactivateIdx)).not.toContain("DOCUMENT_REQUESTED");
  });

  it("implements complete authorized RPC handlers and emitters for all 5 new events in 20261216210000", () => {
    const wide = read("supabase/migrations/20261216210000_academics_wide_notification_events.sql");
    expect(wide).toContain("create or replace function public.record_academic_user_notification_fanout");
    expect(wide).toContain("elsif p_event_key = 'DOCUMENT_SUBMITTED' then");
    expect(wide).toContain("elsif p_event_key = 'MARKS_LOCKED' then");
    expect(wide).toContain("elsif p_event_key = 'MARKS_CORRECTION_REQUESTED' then");
    expect(wide).toContain("elsif p_event_key = 'MARKS_CORRECTION_DECIDED' then");
    expect(wide).toContain("elsif p_event_key = 'STUDENT_ENROLLED' then");
    expect(wide).toContain("'NEW_LEAD_RECEIVED'");
    expect(wide).toContain("'LEAD_DELETED'");
    expect(wide).toContain(
      "revoke all on function public.record_academic_user_notification_fanout(text, uuid, jsonb)\n  from public, anon;",
    );

    const subs = read("src/server/services/academic-document-compliance/submissions.ts");
    expect(subs).toContain('eventKey: "DOCUMENT_SUBMITTED"');
    const marks = read("src/server/services/academic-marks/service.ts");
    expect(marks).toContain('eventKey: "MARKS_LOCKED"');
    expect(marks).toContain('eventKey: "MARKS_CORRECTION_REQUESTED"');
    expect(marks).toContain('eventKey: "MARKS_CORRECTION_DECIDED"');
    const enrolments = read("src/server/services/academic-mapping/enrolments.ts");
    expect(enrolments).toContain('eventKey: "STUDENT_ENROLLED"');
  });
});
