import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const panel = read("src/components/admissions/command-center-filters-panel.tsx");

describe("command center clear filters UI", () => {
  it("clears applied filters with a hard navigation, not a cancelled soft transition", () => {
    expect(panel).toContain("Clear all");
    expect(panel).toContain("apply(emptyFilters())");
    expect(panel).toContain("window.location.assign(href)");
    expect(panel).toContain("isCommandCenterFilterEmpty(next)");
    expect(panel).toContain("router.replace(href)");
    expect(panel).not.toMatch(/startTransition\(\(\) => \{\s*if \(!isLatestNavigation/);
    expect(panel).not.toContain('href={clearHref}');
  });

  it("applies empty filters from the modal Clear All action", () => {
    expect(panel).toContain("apply(emptyFilters())");
    expect(panel).toContain("function emptyFilters");
  });
});
