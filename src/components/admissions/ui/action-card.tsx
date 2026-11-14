import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { AdmissionsIcon, type AdmissionsIconName } from "@/lib/admissions/design-system";

/**
 * Compact operational action tile (queue shortcuts, next-step prompts).
 */
export function AdmissionsActionCard({
  title,
  description,
  href,
  icon,
  tone = "navy",
  action,
  className,
}: {
  title: string;
  description?: string;
  href?: string;
  icon?: AdmissionsIconName;
  tone?: "navy" | "action" | "success" | "warning" | "danger";
  action?: ReactNode;
  className?: string;
}) {
  const toneBorder =
    tone === "action"
      ? "border-l-[var(--issm-brand)]"
      : tone === "success"
        ? "border-l-[var(--issm-green)]"
        : tone === "warning"
          ? "border-l-[var(--issm-amber-border)]"
          : tone === "danger"
            ? "border-l-[var(--issm-danger)]"
            : "border-l-[var(--issm-navy)]";

  const body = (
    <div
      className={cn(
        "flex min-w-0 items-start gap-3 rounded-[var(--issm-radius)] border border-[var(--issm-line)] border-l-4 bg-[var(--issm-surface)] p-[var(--issm-adm-space-3)] shadow-[var(--issm-shadow-soft)]",
        toneBorder,
        href && "transition-colors hover:border-[var(--issm-brand)]/35",
        className,
      )}
    >
      {icon ? (
        <span
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--issm-radius-control)] bg-[var(--issm-surface-muted)] text-[var(--issm-navy)]"
          aria-hidden
        >
          <AdmissionsIcon name={icon} className="h-4 w-4" />
        </span>
      ) : null}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]">
          {title}
        </p>
        {description ? (
          <p className="m-0 text-[length:var(--issm-adm-meta)] text-[var(--issm-muted)]">
            {description}
          </p>
        ) : null}
        {action ? <div className="pt-2">{action}</div> : null}
      </div>
    </div>
  );

  if (href) {
    return (
      <Link href={href} prefetch={false} className="block min-w-0 no-underline">
        {body}
      </Link>
    );
  }
  return body;
}
