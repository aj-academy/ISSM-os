/**
 * Admissions button hierarchy contract (Group A + Prompt 02).
 * Prefer existing `@/components/ui/button` variants — do not invent parallel button components.
 * Use `AdmissionsLoadingButton` when an in-flight action needs a spinner.
 *
 * | Intent      | Button props                          | Notes |
 * |-------------|----------------------------------------|-------|
 * | Primary     | `variant="default"`                    | One per working context (accent) |
 * | Secondary   | `variant="navy"`                       | Navy emphasis / alternate primary path |
 * | Soft        | `variant="secondary"`                  | Soft filled (shared modules) |
 * | Outline     | `variant="outline"`                    | Navigation / alternate |
 * | Tertiary    | `variant="ghost"`                      | Dismiss / low emphasis |
 * | Destructive | `variant="destructive"`                | Confirm cancels / delete |
 * | Icon        | `size="icon"` + accessible name        | Required aria-label |
 * | Large       | `size="lg"`                            | Sparse marketing / empty-state CTAs |
 * | Small       | `size="sm"`                            | Dense toolbars |
 */
export const ADMISSIONS_BUTTON_HIERARCHY = {
  primary: "default",
  secondary: "navy",
  soft: "secondary",
  outline: "outline",
  tertiary: "ghost",
  destructive: "destructive",
  icon: "icon",
  sizeSmall: "sm",
  sizeMedium: "default",
  sizeLarge: "lg",
  sizeIcon: "icon",
} as const;
