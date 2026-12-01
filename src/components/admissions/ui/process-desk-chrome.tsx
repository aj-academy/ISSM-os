import type { ReactNode } from "react";
import { AdmissionsBackButton } from "@/components/admissions/ui/back-button";
import { AdmissionsPageHeader } from "@/components/admissions/ui/page-header";

/**
 * Shared Admissions Process desk chrome — shell already owns the page title.
 * Keep only Back + optional action cluster; no duplicate title/role/subtitle.
 */
export function AdmissionsProcessDeskChrome({
  fallbackHref = "/admissions/dashboard",
  actions,
}: {
  fallbackHref?: string;
  actions?: ReactNode;
}) {
  return (
    <AdmissionsPageHeader
      className="relative mb-3 border-b-0 pb-0 [&>div:last-child]:ml-auto"
      actions={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {actions}
          <AdmissionsBackButton
            label="Back To previous page"
            fallbackHref={fallbackHref}
            compactOnMobile={false}
            className="border-0 bg-transparent text-[var(--issm-ink)] shadow-none hover:bg-transparent [&_svg]:text-[#c93656]"
          />
        </div>
      }
    />
  );
}
