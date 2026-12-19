import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Global interaction affordances", () => {
  it("Button primitive uses pointer and disabled not-allowed", () => {
    const src = read("src/components/ui/button.tsx");
    expect(src).toContain("cursor-pointer");
    expect(src).toContain("disabled:cursor-not-allowed");
    expect(src).not.toContain("disabled:pointer-events-none");
  });

  it("Input primitive uses text cursor (not pointer)", () => {
    const src = read("src/components/ui/input.tsx");
    expect(src).toContain("cursor-text");
    expect(src).toContain("disabled:cursor-not-allowed");
    expect(src).toContain("file:cursor-pointer");
  });

  it("does not apply wildcard pointer cursors", () => {
    const css = read("src/app/globals.css");
    expect(css).not.toMatch(/(?<!\/\*[\s\S]*?)\*\s*\{\s*cursor:\s*pointer/);
    expect(css).not.toMatch(/^\s*\*\s*\{\s*cursor:\s*pointer/m);
    expect(css).toContain(".issm-nav-btn");
    expect(css).toContain("cursor: pointer");
    expect(css).toContain("cursor: text");
    expect(css).toContain("cursor: not-allowed");
  });

  it("timetable empty slots and blocks expose pointer when interactive", () => {
    const src = read("src/components/timetable/week-calendar-grid.tsx");
    expect(src).toContain("cursor-pointer");
    expect(src).toContain("cursor-not-allowed");
    expect(src).toContain('data-timetable-slot="empty"');
    expect(src).toContain('<button');
  });

  it("Admissions select/textarea cursors are semantic", () => {
    const src = read("src/components/admissions/ui/field.tsx");
    expect(src).toContain("cursor-pointer");
    expect(src).toContain("cursor-text");
  });
});
