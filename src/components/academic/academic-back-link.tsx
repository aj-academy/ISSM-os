import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/** Canonical Back control for nested Academics detail pages. */
export function AcademicBackLink({
  href,
  label = "Back",
  className,
}: {
  href: string;
  label?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-label={label === "Back" ? "Back" : label}
      className={cn(
        "academic-back-link inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold text-[var(--issm-muted)] transition-colors hover:bg-accent hover:text-[var(--issm-ink)]",
        className,
      )}
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {label}
    </Link>
  );
}
