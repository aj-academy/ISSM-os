import Link from "next/link";
import { cn } from "@/lib/utils";

export type AdmissionsBreadcrumbItem = {
  label: string;
  href?: string;
};

/**
 * Compact breadcrumb row with horizontal overflow instead of word-stacking.
 */
export function AdmissionsBreadcrumbs({
  items,
  className,
}: {
  items: AdmissionsBreadcrumbItem[];
  className?: string;
}) {
  if (items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      <ol className="m-0 flex list-none flex-nowrap items-center gap-1 overflow-x-auto p-0 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)] scrollbar-hidden">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`} className="flex shrink-0 items-center gap-1">
              {index > 0 ? <span aria-hidden>/</span> : null}
              {item.href && !last ? (
                <Link
                  href={item.href}
                  className="max-w-[10rem] truncate font-semibold text-[var(--issm-navy)] no-underline hover:underline"
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  className={cn(
                    "max-w-[12rem] truncate",
                    last && "font-semibold text-[var(--issm-ink)]",
                  )}
                  aria-current={last ? "page" : undefined}
                >
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
