export type NavLink = {
  href: string;
  label: string;
  key: string;
  icon?: string;
  /** Optional sidebar group label (Admissions grouped nav). */
  group?: string;
  /** Always-visible link shown above every group, without a heading. */
  pinned?: boolean;
  /** Soft-disabled nav item (visible but not navigable). */
  disabled?: boolean;
  /** Short note shown when disabled (e.g. upcoming phase). */
  disabledHint?: string;
};
