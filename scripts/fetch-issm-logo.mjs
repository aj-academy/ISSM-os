/**
 * Legacy helper — prefer the official HD asset at public/branding/issm-logo-hd.png.
 * Regenerating from the old admissions site will overwrite institutional branding.
 *
 * Canonical paths:
 * - public/branding/issm-logo-hd.png (source)
 * - public/issm-logo.png (web)
 * - public/email/issm-logo.png (email)
 */
console.error(
  "Refusing to overwrite institutional logo from the legacy admissions site.\n" +
    "Place the official HD PNG at public/branding/issm-logo-hd.png and regenerate optimized copies instead.",
);
process.exit(1);
