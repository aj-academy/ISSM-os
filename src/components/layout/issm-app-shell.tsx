"use client";

import type { ReactNode } from "react";
import { useId, useState } from "react";
import Link from "next/link";
import { IssmLogo } from "@/components/shared/issm-logo";
import { IssmSidebarNav } from "@/components/layout/issm-sidebar-nav";
import { AcademicsSidebarScrollRegion } from "@/components/layout/academics-sidebar-scroll";
import { ModuleSwitcher } from "@/components/layout/module-switcher";
import { SignOutButton } from "@/components/layout/sign-out-button";
import type { OsModule } from "@/lib/modules/catalog";
import { MODULE_LABEL } from "@/lib/modules/catalog";
import type { NavLink } from "@/lib/navigation/types";

export function IssmAppShell({
  module,
  productLabel,
  pageTitle,
  pageSubtitle,
  userName,
  roleLabel,
  sidebarLinks,
  sidebarCurrent,
  modules,
  headerExtras,
  chrome = "default",
  suppressPageTitle = false,
  institutionLabel,
  institutionShortName,
  children,
}: {
  module: OsModule;
  productLabel?: string;
  pageTitle: string;
  pageSubtitle?: string;
  userName: string;
  roleLabel: string;
  sidebarLinks: NavLink[];
  sidebarCurrent: string;
  modules: OsModule[];
  headerExtras?: ReactNode;
  /** Academic Admin dashboard chrome: no topbar Modules/Sign out; Sign out in sidebar. */
  chrome?: "default" | "academic-admin";
  /** Hide the main h1 block (e.g. Academic Admin dashboard). Bell/extras still render. */
  suppressPageTitle?: boolean;
  institutionLabel?: string;
  institutionShortName?: string | null;
  children: ReactNode;
}) {
  const moduleName = productLabel ?? MODULE_LABEL[module];
  const academicAdminChrome = chrome === "academic-admin";
  const showTitleBlock = !suppressPageTitle;
  const admissionsShell = module === "ADMISSIONS";

  const academicsShell = module === "ACADEMICS";
  /** Placement outer shell density matches Academics sidebar/content padding without table compaction. */
  const placementsShell = module === "PLACEMENTS" && academicAdminChrome;

  const [openForRoute, setOpenForRoute] = useState<string | null>(null);
  const routeKey = `${sidebarCurrent}:${pageTitle}`;
  const navOpen = openForRoute === routeKey;
  const navId = useId();

  const institutionText = institutionLabel
    ? institutionShortName
      ? `${institutionLabel} (${institutionShortName})`
      : institutionLabel
    : null;

  const shellClass = academicsShell
    ? "issm-shell issm-shell-academics scrollbar-hidden"
    : placementsShell
      ? "issm-shell issm-shell-placements scrollbar-hidden"
      : admissionsShell
        ? "issm-shell issm-shell-admissions scrollbar-hidden"
        : "issm-shell scrollbar-hidden";

  return (
    <div className={shellClass} data-nav-open={navOpen ? "true" : "false"}>
      {admissionsShell ? (
        <button
          type="button"
          className="issm-nav-toggle"
          aria-expanded={navOpen}
          aria-controls={navId}
          onClick={() => setOpenForRoute(navOpen ? null : routeKey)}
        >
          {navOpen ? "Close menu" : "Menu"}
        </button>
      ) : null}
      {admissionsShell && navOpen ? (
        <button
          type="button"
          className="issm-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setOpenForRoute(null)}
        />
      ) : null}
      <aside id={navId} className="issm-sidebar scrollbar-hidden">
        <div className={academicAdminChrome ? "issm-brand issm-brand-logo-only" : "issm-brand"}>
          <IssmLogo variant="sidebar" />
          {academicAdminChrome ? null : (
            <div>
              <b className="block text-[var(--issm-navy)]">{moduleName}</b>
              <small className="text-[10px] text-[var(--issm-muted)]">ISSM College OS</small>
            </div>
          )}
        </div>
        {academicsShell ? (
          <AcademicsSidebarScrollRegion>
            <IssmSidebarNav links={sidebarLinks} current={sidebarCurrent} />
          </AcademicsSidebarScrollRegion>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto scrollbar-hidden">
            <IssmSidebarNav links={sidebarLinks} current={sidebarCurrent} />
          </div>
        )}
        <div className="issm-side-user">
          <b className="text-[11px]">{userName}</b>
          <small className="mb-1 block text-[9px] text-[var(--issm-muted)]">{roleLabel}</small>
          {institutionText ? (
            <small className="mb-2 block text-[9px] text-[var(--issm-muted)]">{institutionText}</small>
          ) : null}
          {academicAdminChrome ? <SignOutButton /> : null}
        </div>
      </aside>
      <div className="issm-main min-w-0">
        {academicAdminChrome ? null : (
          <header className="issm-topbar">
            <div className="min-w-0">
              <p className="m-0 truncate text-base font-bold text-[var(--issm-ink)]">{pageTitle}</p>
              {pageSubtitle ? (
                <small className="text-[10px] text-[var(--issm-muted)]">{pageSubtitle}</small>
              ) : null}
              {institutionText ? (
                <small className="mt-0.5 block text-[10px] text-[var(--issm-muted)]">
                  {institutionText}
                </small>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden text-[11px] text-[var(--issm-muted)] sm:inline" aria-hidden>
                Search coming soon
              </span>
              <Link href="/" className="text-[11px] font-bold text-[var(--issm-brand-dark)] hover:underline">
                Modules
              </Link>
              <ModuleSwitcher modules={modules} current={module} />
              {headerExtras}
              <div className="hidden text-right text-[10px] leading-tight text-[var(--issm-muted)] md:block">
                <div className="font-semibold text-[var(--issm-ink)]">{userName}</div>
                <div>{roleLabel}</div>
              </div>
              <SignOutButton />
            </div>
          </header>
        )}
        <div className="issm-content scrollbar-hidden">
          {showTitleBlock || (academicAdminChrome && headerExtras) ? (
            <div
              className={
                showTitleBlock
                  ? "issm-page-head"
                  : "mb-3 flex items-center justify-end"
              }
            >
              {showTitleBlock ? (
                <div>
                  <h1>{pageTitle}</h1>
                  {pageSubtitle ? <p>{pageSubtitle}</p> : null}
                </div>
              ) : (
                <div />
              )}
              {academicAdminChrome && headerExtras ? (
                <div className="flex items-center gap-2">{headerExtras}</div>
              ) : null}
            </div>
          ) : null}
          {children}
        </div>
      </div>
    </div>
  );
}
