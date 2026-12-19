import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("lead delete notify and monitor", () => {
  it("exports notifyLeadDeleted with admin + super-admin recipients and CTAs", () => {
    const notify = read("src/server/services/notifications/lead-operational-notifications.ts");
    expect(notify).toContain("export async function resolveSuperAdminRecipientIds");
    expect(notify).toContain("export async function notifyLeadDeleted");
    expect(notify).toContain("export async function processLeadDeletionNotifyIntents");
    expect(notify).toMatch(/deletedCount >= 1/);
    expect(notify).toContain("resolveAdmissionsAdminRecipientIds");
    expect(notify).toContain("/admissions/deleted-leads/");
    expect(notify).toContain("/admissions/deleted-leads?bulk=");
    expect(notify).toContain('eventType: "LEAD_DELETED"');
    expect(notify).not.toContain("excludeUserIds: [input.actorUserId");
  });

  it("gates row delete without CLOSED status requirement", () => {
    const menu = read("src/components/admissions/lead-row-more-menu.tsx");
    expect(menu).toContain("const canDelete = canManageLeads && !convertedApplicationId");
    expect(menu).not.toContain("ADMISSION_LEAD_TRANSITIONS");
    expect(menu).toContain("Delete");
    expect(menu).toContain("LeadDeleteDialog");
  });

  it("keeps deleted leads monitor read-only", () => {
    const workspace = read("src/components/admissions/deleted-leads-monitor-workspace.tsx");
    expect(workspace).not.toMatch(/onRestore|restoreLead|purgeLead/i);
    const detail = read("src/app/(protected)/admissions/deleted-leads/[leadId]/page.tsx");
    expect(detail).toContain("no restore from this screen");
    expect(detail).not.toMatch(/purge|TrashAction|restoreLead/i);
  });
});