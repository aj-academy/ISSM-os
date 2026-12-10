import { AdmissionsProgressLoader } from "@/components/admissions/ui";

function routeLoadingLabel(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return "Loading…";
  const withEllipsis = trimmed.endsWith("…") ? trimmed : trimmed.replace(/\.\.\.$/, "…");
  if (/^loading\b/i.test(withEllipsis)) {
    return withEllipsis.endsWith("…") ? withEllipsis : `${withEllipsis}…`;
  }
  return `Loading ${withEllipsis}…`;
}

/**
 * Academics route loading — exact AdmissionsProgressLoader brand bar.
 * Used by Ops*Skeleton wrappers so all Academics loading.tsx share one lifecycle.
 */
export function AcademicsRouteLoading({
  title = "Loading",
  detail,
  tone = "brand",
  className,
}: {
  title?: string;
  detail?: string;
  tone?: "brand" | "green";
  className?: string;
}) {
  return (
    <AdmissionsProgressLoader
      label={routeLoadingLabel(title)}
      detail={detail}
      tone={tone}
      fullScreen
      className={className}
    />
  );
}
