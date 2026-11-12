/**
 * When Auth code exchange fails, never dump the user on /reset-password without a
 * recovery session. Route them back to the module-aware forgot-password page.
 */
export function recoveryFailurePath(next: string): string {
  try {
    const parsed = new URL(next, "http://local.invalid");
    if (parsed.pathname === "/reset-password") {
      const moduleParam = (parsed.searchParams.get("module") || "").trim().toUpperCase();
      if (moduleParam === "VENDOR") {
        return "/vendor/forgot-password?error=recovery_link_invalid";
      }
      const safeModule = moduleParam || "ACADEMICS";
      return `/forgot-password?error=recovery_link_invalid&module=${encodeURIComponent(safeModule)}`;
    }
  } catch {
    // Fall through to generic forgot-password.
  }
  return "/forgot-password?error=recovery_link_invalid";
}

export function isPasswordResetDestination(next: string): boolean {
  try {
    return new URL(next, "http://local.invalid").pathname === "/reset-password";
  } catch {
    return false;
  }
}
