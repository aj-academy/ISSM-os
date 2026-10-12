/** Signals that change whether a Placement row action menu stays open. */
export type PlacementMoreMenuSignal =
  | "toggle"
  | "outside-pointer"
  | "escape"
  | "item-activate"
  | "other-menu"
  | "modal-open";

export const PLACEMENT_MORE_MENU_OPEN_EVENT = "issm:placement-more-menu-open";

/**
 * One open menu at a time. Toggle flips the current menu.
 * Outside pointer, Escape, View/Edit activation, another row's menu,
 * and any opening dialog all close it.
 */
export function nextPlacementMoreMenuOpen(open: boolean, signal: PlacementMoreMenuSignal): boolean {
  if (signal === "toggle") return !open;
  return false;
}

export function clampMenuToViewport(
  anchor: { top: number; right: number; bottom: number; left: number },
  menu: { width: number; height: number },
  viewport: { width: number; height: number },
): { top: number; left: number } {
  const gap = 4;
  const margin = 8;
  let top = anchor.bottom + gap;
  if (top + menu.height > viewport.height - margin) {
    const above = anchor.top - gap - menu.height;
    top = above >= margin ? above : Math.max(margin, viewport.height - margin - menu.height);
  }
  if (top < margin) top = margin;

  let left = anchor.right - menu.width;
  if (left < margin) left = margin;
  if (left + menu.width > viewport.width - margin) {
    left = Math.max(margin, viewport.width - margin - menu.width);
  }
  return { top, left };
}
