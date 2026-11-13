import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PLACEMENT_MORE_MENU_OPEN_EVENT,
  clampMenuToViewport,
  nextPlacementMoreMenuOpen,
} from "@/lib/placement/more-menu";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement row action menu", () => {
  it("opens on toggle and closes on the same control", () => {
    expect(nextPlacementMoreMenuOpen(false, "toggle")).toBe(true);
    expect(nextPlacementMoreMenuOpen(true, "toggle")).toBe(false);
  });

  it("closes on an outside pointer", () => {
    expect(nextPlacementMoreMenuOpen(true, "outside-pointer")).toBe(false);
  });

  it("closes on Escape", () => {
    expect(nextPlacementMoreMenuOpen(true, "escape")).toBe(false);
  });

  it("closes after View or Edit activates a menu item", () => {
    expect(nextPlacementMoreMenuOpen(true, "item-activate")).toBe(false);
    expect(nextPlacementMoreMenuOpen(true, "item-activate")).toBe(false);
  });

  it("closes the previous menu when another student menu opens", () => {
    expect(nextPlacementMoreMenuOpen(true, "other-menu")).toBe(false);
    expect(nextPlacementMoreMenuOpen(false, "other-menu")).toBe(false);
  });

  it("closes when a modal opens", () => {
    expect(nextPlacementMoreMenuOpen(true, "modal-open")).toBe(false);
  });

  it("keeps the menu inside a phone viewport and flips upward near the bottom", () => {
    const phone = { width: 390, height: 700 };
    const menu = { width: 176, height: 96 };
    const nearRight = clampMenuToViewport(
      { top: 120, right: 380, bottom: 160, left: 340 },
      menu,
      phone,
    );
    expect(nearRight.left).toBeGreaterThanOrEqual(8);
    expect(nearRight.left + menu.width).toBeLessThanOrEqual(phone.width - 8);
    expect(nearRight.top).toBeGreaterThanOrEqual(8);

    const nearBottom = clampMenuToViewport(
      { top: 640, right: 200, bottom: 680, left: 160 },
      menu,
      phone,
    );
    expect(nearBottom.top).toBe(640 - 4 - menu.height);
    expect(nearBottom.top + menu.height).toBeLessThanOrEqual(phone.height - 8);

    const tablet = clampMenuToViewport(
      { top: 200, right: 760, bottom: 240, left: 720 },
      menu,
      { width: 768, height: 1024 },
    );
    expect(tablet.left + menu.width).toBeLessThanOrEqual(768 - 8);
    expect(tablet.top).toBe(244);
  });

  it("wires keyboard, outside click, exclusive open, and modal close in the shared menu", () => {
    const menu = read("src/components/placement/placement-more-menu.tsx");
    const workspace = read("src/components/placement/placement-student-data-workspace.tsx");
    expect(menu).not.toContain("<details");
    expect(menu).toContain('aria-haspopup="menu"');
    expect(menu).toContain("aria-expanded={open}");
    expect(menu).toContain('role="menu"');
    expect(menu).toContain('apply("toggle")');
    expect(menu).toContain('apply("outside-pointer")');
    expect(menu).toContain('apply("escape")');
    expect(menu).toContain('apply("item-activate")');
    expect(menu).toContain('apply("other-menu")');
    expect(menu).toContain('apply("modal-open")');
    expect(menu).toContain("PLACEMENT_MORE_MENU_OPEN_EVENT");
    expect(PLACEMENT_MORE_MENU_OPEN_EVENT).toBe("issm:placement-more-menu-open");
    expect(menu).toContain("createPortal");
    expect(menu).toContain("clampMenuToViewport");
    expect(menu).toContain("ArrowDown");
    expect(menu).toContain("ArrowUp");
    expect(menu).toContain("pointerdown");
    expect(menu).toContain("touch-manipulation");
    expect(menu).toContain("min-h-11");
    expect(menu).toContain("HTMLDialogElement");
    expect(menu).toContain("buttonRef.current?.focus()");
    expect(workspace).toContain("PlacementMoreMenu");
    expect(workspace).toContain("View");
    expect(workspace).toContain("openEdit(student.studentId)");
    const dataset = read("src/server/services/placement/student-dataset.ts");
    expect(dataset).toContain("updateQualificationByStudentKey");
    expect(dataset).toContain("placement_identity_id");
  });
});
