"use client";

import type { ReactNode } from "react";
import { AdmissionsBackButton } from "@/components/admissions/ui";
import {
  AcademicsDeskSubnav,
  type AcademicsDeskSubnavItem,
} from "@/components/academics/desk/academics-desk-subnav";
import { cn } from "@/lib/utils";

/** Shared header utility class kept exported for compatibility. */
export const ACADEMICS_DESK_HEADER_CLASS =
  "relative mb-3 border-b-0 pb-0 [&_h1]:w-full [&_h1]:text-center [&_h1]:text-[18px] [&_h1]:font-bold [&_h1]:leading-snug [&_h1]:text-[#111827] sm:[&_h1]:text-[19px] [&>div:first-child]:w-full [&>div:last-child]:static [&>div:last-child]:mt-2 [&>div:last-child]:flex [&>div:last-child]:justify-end sm:[&>div:last-child]:absolute sm:[&>div:last-child]:right-0 sm:[&>div:last-child]:top-0 sm:[&>div:last-child]:mt-0";

export const ACADEMICS_DESK_BACK_CLASS =
  "border-0 bg-transparent px-2 font-medium text-[var(--issm-ink)] shadow-none hover:border-transparent hover:bg-transparent hover:opacity-80 [&_svg]:text-[#c93656]";

/**
 * Academics desk page chrome: horizontal subnav → accessible page heading (sr-only) → optional back control.
 * Redundant standalone visual section/page headings are omitted while preserving screen-reader h1 landmarks.
 * Back navigation is opt-in: normal Academics desk views have sidebar and tab navigation.
 * Nested detail pages that need a parent return use AcademicBackLink instead.
 */
export function AcademicsDeskPageChrome({
  title,
  subnavItems,
  subnav,
  subnavAriaLabel,
  showBack = false,
  backFallbackHref = "/academics/admin",
  backLabel = "Back",
  children,
  className,
}: {
  title: string;
  subnavItems?: readonly AcademicsDeskSubnavItem[];
  /** Custom subnav node rendered above the content. */
  subnav?: ReactNode;
  subnavAriaLabel?: string;
  showBack?: boolean;
  backFallbackHref?: string;
  backLabel?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("max-w-full min-w-0 space-y-4 overflow-x-hidden", className)}>
      <h1 className="sr-only">{title}</h1>
      {subnav
        ? subnav
        : subnavItems && subnavItems.length > 0
          ? (
              <AcademicsDeskSubnav
                items={subnavItems}
                ariaLabel={subnavAriaLabel || title}
              />
            )
          : null}
      {showBack ? (
        <div className="flex items-center justify-end">
          <AdmissionsBackButton
            label={backLabel}
            fallbackHref={backFallbackHref}
            compactOnMobile={false}
            className={ACADEMICS_DESK_BACK_CLASS}
          />
        </div>
      ) : null}
      {children}
    </div>
  );
}
