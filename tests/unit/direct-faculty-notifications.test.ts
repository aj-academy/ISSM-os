import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canSendDirectFacultyNotifications,
  containsUnsafeMarkup,
  DIRECT_FACULTY_MESSAGE_MAX,
  DIRECT_FACULTY_TITLE_MAX,
  SAFE_FACULTY_DESTINATION_PRESETS,
  validateDirectFacultyDestination,
  validateDirectFacultyNotificationInput,
} from "@/lib/notifications/direct-faculty";
import { NOTIFICATION_EVENT_KEYS } from "@/types/notifications";

const ROOT = process.cwd();
const MIGRATION_PATH = path.join(
  ROOT,
  "supabase",
  "migrations",
  "20261217130000_direct_faculty_notifications.sql",
);
const ALLOWLIST_PATH = path.join(ROOT, "scripts", "production-migration-allowlist.txt");

describe("Direct Faculty Notifications — validation & XSS/route safety", () => {
  const validUuid1 = "11111111-1111-4111-8111-111111111111";
  const validUuid2 = "22222222-2222-4222-8222-222222222222";
  const validIdem = "direct_notif_key_1234567890";

  it("accepts valid selected faculty input and deduplicates profile IDs", () => {
    const res = validateDirectFacultyNotificationInput({
      selectionMode: "SELECTED",
      facultyProfileIds: [validUuid1, validUuid1, validUuid2],
      title: "Marks submission deadline",
      message: "Please finalize and submit Semester 3 internal marks before 5 PM today.",
      ctaPath: "/academics/faculty/marks",
      idempotencyKey: validIdem,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.selectionMode).toBe("SELECTED");
      expect(res.data.facultyProfileIds).toEqual([validUuid1, validUuid2]);
      expect(res.data.ctaPath).toBe("/academics/faculty/marks");
    }
  });

  it("accepts ALL selection mode without facultyProfileIds", () => {
    const res = validateDirectFacultyNotificationInput({
      selectionMode: "ALL",
      title: "Faculty meeting",
      message: "Academic review meeting starts at 3:00 PM in Seminar Hall A.",
      ctaPath: "",
      idempotencyKey: validIdem,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.selectionMode).toBe("ALL");
      expect(res.data.facultyProfileIds).toEqual([]);
      expect(res.data.ctaPath).toBeNull();
    }
  });

  it("rejects HTML and script injection in title and message", () => {
    expect(containsUnsafeMarkup("<script>alert(1)</script>")).toBe(true);
    expect(containsUnsafeMarkup("<img src=x onerror=alert(1)>")).toBe(true);
    expect(containsUnsafeMarkup("javascript:alert(1)")).toBe(true);
    expect(containsUnsafeMarkup("data:text/html;base64,abc")).toBe(true);

    const badTitle = validateDirectFacultyNotificationInput({
      selectionMode: "ALL",
      title: "<b>Urgent</b>",
      message: "Valid plain text message body.",
      idempotencyKey: validIdem,
    });
    expect(badTitle.ok).toBe(false);

    const badBody = validateDirectFacultyNotificationInput({
      selectionMode: "ALL",
      title: "Valid Title",
      message: "Click <a href='javascript:alert(1)'>here</a> now.",
      idempotencyKey: validIdem,
    });
    expect(badBody.ok).toBe(false);
  });

  it("enforces title and message min/max lengths", () => {
    expect(
      validateDirectFacultyNotificationInput({
        selectionMode: "ALL",
        title: "Hi",
        message: "Valid message body.",
        idempotencyKey: validIdem,
      }).ok,
    ).toBe(false);

    expect(
      validateDirectFacultyNotificationInput({
        selectionMode: "ALL",
        title: "A".repeat(DIRECT_FACULTY_TITLE_MAX + 1),
        message: "Valid message body.",
        idempotencyKey: validIdem,
      }).ok,
    ).toBe(false);

    expect(
      validateDirectFacultyNotificationInput({
        selectionMode: "ALL",
        title: "Valid title",
        message: "Hi",
        idempotencyKey: validIdem,
      }).ok,
    ).toBe(false);

    expect(
      validateDirectFacultyNotificationInput({
        selectionMode: "ALL",
        title: "Valid title",
        message: "M".repeat(DIRECT_FACULTY_MESSAGE_MAX + 1),
        idempotencyKey: validIdem,
      }).ok,
    ).toBe(false);
  });

  it("restricts destination links strictly to safe internal Faculty Academics routes", () => {
    for (const preset of SAFE_FACULTY_DESTINATION_PRESETS) {
      expect(validateDirectFacultyDestination(preset.path).valid).toBe(true);
    }
    expect(validateDirectFacultyDestination("").valid).toBe(true);
    expect(validateDirectFacultyDestination("https://evil.example/phish").valid).toBe(false);
    expect(validateDirectFacultyDestination("//evil.example").valid).toBe(false);
    expect(validateDirectFacultyDestination("javascript:alert(1)").valid).toBe(false);
    expect(validateDirectFacultyDestination("/academics/admin/users").valid).toBe(false);
    expect(validateDirectFacultyDestination("/academics/coordinator/marks").valid).toBe(false);
    expect(validateDirectFacultyDestination("/admissions/leads").valid).toBe(false);
    expect(validateDirectFacultyDestination("/academics/faculty/../admin").valid).toBe(false);
    expect(validateDirectFacultyDestination("/academics/faculty/marks?foo=<script>").valid).toBe(
      false,
    );
  });

  it("requires valid idempotency key and non-empty selection when mode is SELECTED", () => {
    expect(
      validateDirectFacultyNotificationInput({
        selectionMode: "SELECTED",
        facultyProfileIds: [],
        title: "Valid title",
        message: "Valid message body.",
        idempotencyKey: validIdem,
      }).ok,
    ).toBe(false);

    expect(
      validateDirectFacultyNotificationInput({
        selectionMode: "ALL",
        title: "Valid title",
        message: "Valid message body.",
        idempotencyKey: "short",
      }).ok,
    ).toBe(false);
  });
});

describe("Direct Faculty Notifications — role authorization", () => {
  it("permits Academics Admin, Super Admin, Global Super Admin, and Faculty Coordinator only", () => {
    expect(canSendDirectFacultyNotifications(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canSendDirectFacultyNotifications(["SUPER_ADMIN"])).toBe(true);
    expect(canSendDirectFacultyNotifications(["MODULE_ADMIN"])).toBe(true);
    expect(canSendDirectFacultyNotifications(["FACULTY_COORDINATOR"])).toBe(true);
    expect(canSendDirectFacultyNotifications(["FACULTY"])).toBe(false);
    expect(canSendDirectFacultyNotifications(["STUDENT"])).toBe(false);
    expect(canSendDirectFacultyNotifications([])).toBe(false);
  });
});

describe("Direct Faculty Notifications — additive migration & security gates", () => {
  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");
  const allowlist = fs.readFileSync(ALLOWLIST_PATH, "utf8");

  it("includes FACULTY_DIRECT_NOTIFICATION in types and SQL constraint while preserving Admissions keys", () => {
    expect(NOTIFICATION_EVENT_KEYS).toContain("FACULTY_DIRECT_NOTIFICATION");
    expect(sql).toContain("'FACULTY_DIRECT_NOTIFICATION'");
    for (const admissionsKey of [
      "NEW_LEAD_RECEIVED",
      "LEAD_ASSIGNED",
      "LEAD_REASSIGNED",
      "FOLLOWUP_DUE",
      "FOLLOWUP_OVERDUE",
      "APPLICATION_SUBMITTED",
      "ADMISSION_STATUS_CHANGED",
      "LEAD_DELETED",
    ]) {
      expect(sql).toContain(`'${admissionsKey}'`);
    }
  });

  it("enforces institution, campus, coordinator academic scope, REAL/TEST isolation, and fail-closed recipient check", () => {
    expect(sql).toContain("public.list_authorized_direct_faculty_recipients");
    expect(sql).toContain("public.send_direct_faculty_notification");
    expect(sql).toContain("public.list_sent_direct_faculty_notifications");
    expect(sql).toContain("public.user_id_data_class_visible(fp.user_id)");
    expect(sql).toContain("public.data_scope_memberships");
    expect(sql).toContain("public.current_app_user_has_campus_access");
    expect(sql).toContain("public.coordinator_has_scope");
    expect(sql).toContain("if v_authorized_count <> v_requested_count then");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("revoke all on function public.list_authorized_direct_faculty_recipients(uuid)");
    expect(sql).toContain(
      "revoke all on function public.send_direct_faculty_notification(text, uuid[], text, text, text, text, uuid)",
    );
    expect(sql).toContain(
      "revoke all on function public.list_sent_direct_faculty_notifications(integer)",
    );
  });

  it("keeps 20261217130000_direct_faculty_notifications.sql out of Production allowlist pending owner approval", () => {
    expect(allowlist).not.toContain("20261217130000_direct_faculty_notifications.sql");
  });
});

describe("Direct Faculty Notifications — UI & page wiring", () => {
  it("mounts Send Notification workspace on Admin and Coordinator pages only, keeping Faculty/Student Inbox-only", () => {
    const adminPage = fs.readFileSync(
      path.join(ROOT, "src", "app", "(protected)", "academics", "admin", "notifications", "page.tsx"),
      "utf8",
    );
    const coordPage = fs.readFileSync(
      path.join(ROOT, "src", "app", "(protected)", "coordinator", "notifications", "page.tsx"),
      "utf8",
    );
    const facultyPage = fs.readFileSync(
      path.join(ROOT, "src", "app", "(protected)", "faculty", "notifications", "page.tsx"),
      "utf8",
    );
    const studentPage = fs.readFileSync(
      path.join(ROOT, "src", "app", "(protected)", "student", "notifications", "page.tsx"),
      "utf8",
    );

    expect(adminPage).toContain("DirectFacultyNotificationWorkspace");
    expect(coordPage).toContain("DirectFacultyNotificationWorkspace");
    expect(facultyPage).toContain("NotificationPageBody");
    expect(facultyPage).not.toContain("DirectFacultyNotificationWorkspace");
    expect(studentPage).toContain("NotificationPageBody");
    expect(studentPage).not.toContain("DirectFacultyNotificationWorkspace");
  });

  it("renders confirmation dialog with recipient count, sent history delivery/read status, and ISSM date formatter", () => {
    const ui = fs.readFileSync(
      path.join(ROOT, "src", "components", "notifications", "direct-faculty-notification-workspace.tsx"),
      "utf8",
    );
    expect(ui).toContain('role="dialog"');
    expect(ui).toContain('aria-modal="true"');
    expect(ui).toContain("Confirm &amp; Send");
    expect(ui).toContain("All Authorized Faculty");
    expect(ui).toContain("Sent History");
    expect(ui).toContain("Delivered:");
    expect(ui).toContain("Read:");
    expect(ui).toContain("formatDisplayDateTime");
  });
});
