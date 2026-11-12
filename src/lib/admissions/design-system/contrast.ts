/**
 * WCAG 2.2 relative-luminance / contrast helpers for design-token validation.
 * Synthetic checks only — no runtime UI dependency.
 */

function srgbChannel(value: number) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Parse #RGB / #RRGGBB into 0–255 channels. */
export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const raw = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(raw)) {
    throw new Error(`Invalid hex colour: ${hex}`);
  }
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : raw;
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
  };
}

export function relativeLuminance(hex: string) {
  const { r, g, b } = parseHexColor(hex);
  return 0.2126 * srgbChannel(r) + 0.7152 * srgbChannel(g) + 0.0722 * srgbChannel(b);
}

/** Contrast ratio of two hex colours (WCAG). */
export function contrastRatio(foreground: string, background: string) {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function meetsWcagAa(foreground: string, background: string, largeText = false) {
  const ratio = contrastRatio(foreground, background);
  return ratio >= (largeText ? 3 : 4.5);
}

export function meetsWcagAaUi(foreground: string, background: string) {
  return contrastRatio(foreground, background) >= 3;
}
