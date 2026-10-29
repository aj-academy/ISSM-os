/** Intrinsic pixel size of `public/issm-logo.png` and email asset (same aspect). */
export const ISSM_LOGO_INTRINSIC = { width: 800, height: 500 } as const;

/** Display width for transactional email headers (keeps original proportions). */
export const ISSM_EMAIL_LOGO_DISPLAY_WIDTH = 180;

/** Public web path for the institutional logo (app UI via next/image). */
export const ISSM_LOGO_PUBLIC_PATH = "/issm-logo.png";

/** Dedicated email PNG (smaller payload; same artwork). */
export const ISSM_EMAIL_LOGO_PUBLIC_PATH = "/email/issm-logo.png";

export const ISSM_BRAND_COLORS = {
  red: "#e81848",
  navy: "#283068",
  text: "#1a1a2e",
  muted: "#5c5c6f",
  border: "#e6e6eb",
  background: "#ffffff",
  footerBg: "#f7f7f9",
} as const;

export const ISSM_INSTITUTION_DISPLAY_NAME = "ISSM Business School";

export const INSTITUTION_EMAIL_MARKER = "<!-- issm-institution-email -->";
