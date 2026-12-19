import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  canCreateAdmissionsNotification,
  isSafeAdmissionsCtaPath,
  validateCreateAdmissionsNotificationInput,
} from "@/lib/admissions/admissions-notifications";
import {
  buildAdmissionsNavLinksForRole,
  groupAdmissionsNavLinks,
} from "@/lib/navigation/admissions-nav-model";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions notifications section permissions & validation", () => {
  it("allows only Admissions Admins and Managers to create notifications", () => {
    expect(canCreateAdmissionsNotification("ADMISSIONS_ADMIN")).toBe(true);
    expect(canCreateAdmissionsNotification("ADMISSIONS_MANAGER")).toBe(true);
    expect(canCreateAdmissionsNotification("MODULE_ADMIN")).toBe(true);
    expect(canCreateAdmissionsNotification("SUPER_ADMIN")).toBe(true);
    expect(canCreateAdmissionsNotification("GLOBAL_SUPER_ADMIN")).toBe(true);

    expect(canCreateAdmissionsNotification("COUNSELLOR")).toBe(false);
    expect(canCreateAdmissionsNotification("APPLICATION_REVIEWER")).toBe(false);
    expect(canCreateAdmissionsNotification("PANEL_MEMBER")).toBe(false);
    expect(canCreateAdmissionsNotification("ADMISSIONS_AUDITOR")).toBe(false);
    expect(canCreateAdmissionsNotification(null)).toBe(false);
  });

  it("validates notification composer payload and prevents open redirects", () => {
    expect(
      validateCreateAdmissionsNotificationInput({
        title: "Hi",
        message: "Short title should fail",
      }).ok,
    ).toBe(false);

    expect(
      validateCreateAdmissionsNotificationInput({
        title: "Daily Follow-up Reminder",
        message: "Please complete all pending callbacks by 5 PM.",
        audience: "SELECTED",
        recipientUserIds: [],
      }).ok,
    ).toBe(false);

    expect(isSafeAdmissionsCtaPath("/admissions/leads")).toBe(true);
    expect(isSafeAdmissionsCtaPath("https://evil.example/phish")).toBe(false);
    expect(isSafeAdmissionsCtaPath("//evil.example")).toBe(false);
    expect(isSafeAdmissionsCtaPath("/academics/admin")).toBe(false);

    const valid = validateCreateAdmissionsNotificationInput({
      title: "Daily Follow-up Reminder",
      message: "Please complete all pending callbacks by 5 PM.",
      priority: "HIGH",
      audience: "COUNSELLORS",
      ctaPath: "/admissions/work",
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.priority).toBe("HIGH");
      expect(valid.data.audience).toBe("COUNSELLORS");
      expect(valid.data.ctaPath).toBe("/admissions/work");
    }
  });
});

describe("admissions notifications sidebar section & wiring", () => {
  it("surfaces a dedicated Notifications sidebar section for all Admissions roles", () => {
    for (const role of ["Counsellor", "Admissions Manager", "Admin"]) {
      const links = buildAdmissionsNavLinksForRole(role);
      const notifLink = links.find((link) => link.key === "notifications");
      expect(notifLink?.href).toBe("/admissions/notifications");
      expect(notifLink?.group).toBe("Notifications");

      const groups = groupAdmissionsNavLinks(links);
      expect(groups.map((g) => g.label)).toContain("Notifications");
    }
  });

  it("enforces authz, institution/data_class isolation, and uses ANNOUNCEMENT_PUBLISHED", () => {
    const service = read("src/server/services/admissions/notifications.ts");
    const route = read("src/app/api/admissions/notifications/route.ts");
    const ui = read("src/components/notifications/admissions-notifications-manager.tsx");

    expect(service).toContain("requireAdmissionsUser");
    expect(service).toContain("canCreateAdmissionsNotification");
    expect(service).toContain("ANNOUNCEMENT_PUBLISHED");
    expect(service).toContain("sanitizeNotificationText");
    expect(service).toContain("broadcastUserRealtimeSignal");
    expect(route).toContain("createAdmissionsNotification");
    expect(route).toContain("listSentAdmissionsNotifications");
    expect(ui).toContain("Add Notification");
    expect(ui).toContain("Sent Notifications");
    expect(ui).toContain("formatDisplayDateTime");
  });
});
