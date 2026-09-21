import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function AcademicPagination({
  total,
  page,
  pageCount,
  previousHref,
  nextHref,
  className,
}: {
  total: number;
  page: number;
  pageCount: number;
  previousHref: string;
  nextHref: string;
  className?: string;
}) {
  const atStart = page <= 1;
  const atEnd = page >= pageCount;

  return (
    <div
      className={cn(
        "academic-pagination flex flex-wrap items-center justify-between gap-3 text-[13px] text-[var(--issm-muted)]",
        className,
      )}
    >
      <p>
        {total} record{total === 1 ? "" : "s"} · Page {page} of {pageCount}
      </p>
      <div className="flex items-center gap-1.5">
        {atStart ? (
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="academic-page-btn"
            disabled
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Button>
        ) : (
          <Button asChild size="icon" variant="outline" className="academic-page-btn">
            <Link href={previousHref} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </Link>
          </Button>
        )}
        {atEnd ? (
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="academic-page-btn"
            disabled
            aria-label="Next page"
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
        ) : (
          <Button asChild size="icon" variant="outline" className="academic-page-btn">
            <Link href={nextHref} aria-label="Next page">
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}
