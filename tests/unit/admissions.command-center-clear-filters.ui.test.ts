import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const panel = read("src/components/admissions/command-center-filters-panel.tsx");

describe("command center clear filters UI", () => {
  it("clears applied filters with a real navigation link, not a cancelled transition", () => {
    expect(panel).toContain("Clear all");
    expect(panel).toContain('href={clearHref}');
    expect(panel).toContain("prefetch={false}");
    expect(panel).toContain("router.replace(href)");
    expect(panel).toContain("router.refresh()");
    expect(panel).not.toMatch(/startTransition\(\(\) => \{\s*if \(!isLatestNavigation/);
  });

  it("applies empty filters from the modal Clear All action", () => {
    expect(panel).toContain("apply(emptyFilters())");
    expect(panel).toContain("function emptyFilters");
  });
});
