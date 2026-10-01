/**
 * Admissions button hierarchy contract (Group A).
 * Prefer existing `@/components/ui/button` variants — do not invent parallel button components.
 *
 * | Intent      | Button props                          | Notes |
 * |-------------|----------------------------------------|-------|
 * | Primary     | `variant="default"`                    | One per working context |
 * | Secondary   | `variant="outline"`                    | Navigation / alternate |
 * | Tertiary    | `variant="ghost"`                      | Dismiss / low emphasis |
 * | Destructive | `variant="destructive"`                | Confirm cancels / delete |
 * | Icon        | `size="icon"` + accessible name        | Required aria-label |
 */
export const ADMISSIONS_BUTTON_HIERARCHY = {
  primary: "default",
  secondary: "outline",
  tertiary: "ghost",
  destructive: "destructive",
  icon: "icon",
} as const;
