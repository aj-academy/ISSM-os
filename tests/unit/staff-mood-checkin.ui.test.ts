import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const DIALOG = "src/components/wellbeing/daily-mood-checkin-dialog.tsx";
const LAYOUT = "src/app/(protected)/layout.tsx";
const HISTORY_PAGE = "src/app/(protected)/account/wellbeing/page.tsx";
const DASHBOARD_PAGE = "src/app/(protected)/super-admin/staff-wellbeing/page.tsx";

describe("staff mood check-in UI wiring", () => {
  it("mounts a non-blocking dialog from the protected layout only when enabled", () => {
    const layout = read(LAYOUT);
    expect(layout).toContain("DailyMoodCheckinDialog");
    expect(layout).toContain("isStaffMoodCheckinEnabled");
    expect(layout).toContain("moodCheckinEnabled ? <DailyMoodCheckinDialog /> : null");
    expect(layout).toContain("{children}");
  });

  it("asks the required question with five labeled emoji options plus Skip/Submit", () => {
    const dialog = read(DIALOG);
    expect(dialog).toContain("How are you feeling today?");
    expect(dialog).toContain("STAFF_MOOD_OPTIONS");
    expect(dialog).toContain("{option.label}");
    expect(dialog).toContain("{option.emoji}");
    expect(dialog).toContain("Skip");
    expect(dialog).toContain("Submit");
    expect(dialog).toContain("MoodPrivacyNotice");
    expect(dialog).toContain('role="radiogroup"');
    expect(dialog).toContain("aria-label={`${option.score}. ${option.label}`}");
    expect(dialog).toContain("grid-cols-5");
  });

  it("uses session storage so navigation does not re-prompt the same day", () => {
    const dialog = read(DIALOG);
    expect(dialog).toContain("moodCheckinSessionKey");
    expect(dialog).toContain("sessionStorage");
    expect(dialog).toContain("getStaffMoodTodayStatusAction");
  });

  it("wires personal history and authorized aggregate dashboard routes", () => {
    expect(read(HISTORY_PAGE)).toContain("listOwnStaffMoodHistory");
    expect(read(DASHBOARD_PAGE)).toContain("listStaffMoodInstitutionSummary");
    expect(read(DASHBOARD_PAGE)).toContain("guardGlobalSuperAdminRoute");
    expect(read(DASHBOARD_PAGE)).toContain("StaffWellbeingDashboard");
  });
});
