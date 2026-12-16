import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
}

describe("Admissions notification dropdown layering", () => {
  const bell = read("src/components/notifications/admissions-notification-bell.tsx");
  const datePicker = read("src/components/admissions/ui/date-picker.tsx");
  const dateRangeBar = read("src/components/admissions/lead-desk-date-range-bar.tsx");

  it("portals the notification panel to document.body above page filters and date pickers", () => {
    expect(bell).toContain('import { createPortal } from "react-dom"');
    expect(bell).toContain("createPortal(");
    expect(bell).toContain("document.body");
    expect(bell).toContain('data-testid="admissions-notification-panel"');
    expect(bell).toContain("fixed z-[100]");
    expect(bell).toContain("computePanelPosition");
  });

  it("keeps click-outside detection working across both trigger and portaled panel", () => {
    expect(bell).toContain("panelRef");
    expect(bell).toContain("!containerRef.current?.contains(target)");
    expect(bell).toContain("!panelRef.current?.contains(target)");
    expect(bell).toContain('event.key === "Escape"');
  });

  it("preserves existing notification actions and leaves date-picker layering intact", () => {
    expect(bell).toContain("Mark all");
    expect(bell).toContain("Mark read");
    expect(bell).toContain("Preferences");
    expect(bell).toContain("View all notifications");
    expect(datePicker).toContain("z-[95]");
    expect(dateRangeBar).toContain('label="Start date"');
    expect(dateRangeBar).toContain('label="End date"');
  });
});
