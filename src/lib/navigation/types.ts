export type NavLink = {
  href: string;
  label: string;
  key: string;
  icon?: string;
  /** Optional sidebar group label (Admissions grouped nav). */
  group?: string;
  /** Soft-disabled nav item (visible but not navigable). */
  disabled?: boolean;
  /** Short note shown when disabled (e.g. upcoming phase). */
  disabledHint?: string;
};
