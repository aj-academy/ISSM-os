import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("Batch 3 & 4: Notifications, Academics & Placements performance invariants", () => {
  it("gates realtime-token fetch behind inbox eligibility and caches NotificationBell count", () => {
    const provider = read("src/components/notifications/admissions-notification-provider.tsx");
    const bell = read("src/components/notifications/notification-bell.tsx");

    expect(provider).toContain("refreshInboxRef.current({ force: true }).then((isActive) =>");
    expect(provider).toContain("if (cancelled || !isActive) return;");
    expect(provider).toContain('setRealtimeStatus("disabled")');
    expect(provider).toContain("fetchRealtimeTokenConfig");
    expect(provider).toContain("clearRealtimeTokenClientCache");
    expect(bell).toContain("BELL_COUNT_CACHE_TTL_MS");
    expect(bell).toContain("/api/academics/notifications/unread-count");
  });

  it("caches Placements campus scope lookups and paginates Academics report exports", () => {
    const placementsScope = read("src/server/services/placement/campus-scope.ts");
    const academicsReports = read("src/server/services/academics/reports-hub.ts");

    expect(placementsScope).toContain("PLACEMENT_SCOPE_CACHE_TTL_MS");
    expect(placementsScope).toContain("regScopeCache");
    expect(placementsScope).toContain("identityScopeCache");

    expect(academicsReports).toContain("paginateExport");
    expect(academicsReports).toContain('error.code === "57014"');
  });
});
