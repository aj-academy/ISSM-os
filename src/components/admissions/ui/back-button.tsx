"use client";

import { ArrowLeft } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

function sameOriginAdmissionsReferrer() {
  if (typeof window === "undefined" || !document.referrer) return false;
  try {
    const ref = new URL(document.referrer);
    if (ref.origin !== window.location.origin) return false;
    if (ref.href === window.location.href) return false;
    // Prefer prior Admissions app pages; skip login/auth landings.
    if (!ref.pathname.startsWith("/admissions")) return false;
    if (ref.pathname.includes("/login")) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Main-content Back control for Admissions pages.
 * Uses in-app history when useful; otherwise falls back to the Command Center
 * (or modules home when already on the dashboard).
 */
export function AdmissionsBackButton({
  fallbackHref = "/admissions/dashboard",
  className,
  compactOnMobile = true,
  label = "Back",
}: {
  fallbackHref?: string;
  className?: string;
  compactOnMobile?: boolean;
  /** Visible label next to the back icon. */
  label?: string;
}) {
  const router = useRouter();
  const pathname = usePathname() || "";
  const onDashboard = pathname === "/admissions/dashboard" || pathname === "/admissions";

  function onBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      // Soft navigations within Admissions usually have stack depth > 1.
      if (!onDashboard || sameOriginAdmissionsReferrer() || window.history.length > 2) {
        router.back();
        return;
      }
    }
    router.push(onDashboard ? "/" : fallbackHref);
  }

  return (
    <button
      type="button"
      onClick={onBack}
      aria-label={label}
      className={cn(
        "issm-adm-focus-ring inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 text-[13px] font-semibold text-[var(--issm-ink)] transition duration-150",
        "hover:border-[var(--issm-brand)]/40 hover:bg-[var(--issm-brand-soft)]/35",
        "active:translate-y-px",
        className,
      )}
    >
      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
      <span className={cn(compactOnMobile && "hidden sm:inline")}>{label}</span>
    </button>
  );
}
