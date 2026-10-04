"use client";

import type { ReactNode } from "react";
import { Suspense, useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { IssmLogo } from "@/components/shared/issm-logo";
import { IssmSidebarNav } from "@/components/layout/issm-sidebar-nav";
import { AcademicsSidebarScrollRegion } from "@/components/layout/academics-sidebar-scroll";
import { ModuleSwitcher } from "@/components/layout/module-switcher";
import { SignOutButton } from "@/components/layout/sign-out-button";
import type { OsModule } from "@/lib/modules/catalog";
import { MODULE_LABEL } from "@/lib/modules/catalog";
import type { NavLink } from "@/lib/navigation/types";

export type IssmBreadcrumb = {
  label: string;
  href?: string;
};

const ADMISSIONS_SIDEBAR_COLLAPSED_KEY = "issm.admissions.sidebarCollapsed";
const PLACEMENTS_SIDEBAR_COLLAPSED_KEY = "issm.placements.sidebarCollapsed";
const PLACEMENTS_SIDEBAR_DESKTOP = "(min-width: 1025px)";

function subscribeSidebarCollapsed(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = (event: StorageEvent) => {
    if (event.key === ADMISSIONS_SIDEBAR_COLLAPSED_KEY || event.key === null) {
      onStoreChange();
    }
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}

function getSidebarCollapsedSnapshot() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ADMISSIONS_SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function getSidebarCollapsedServerSnapshot() {
  return false;
}

function AdmissionsTopbarSearch() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchQueryKey = searchParams.get("search") ?? "";

  return <AdmissionsTopbarSearchFields key={`${pathname}:${searchQueryKey}`} initialQuery={searchQueryKey} />;
}

function AdmissionsTopbarSearchFields({ initialQuery }: { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
  const router = useRouter();

  function onAdmissionsSearch(raw: string) {
    const q = raw.trim();
    let href = "/admissions/leads";
    if (q) {
      if (/^APP[-_]/i.test(q)) {
        href = `/admissions/applications?search=${encodeURIComponent(q)}`;
      } else if (/^ADM[-_]/i.test(q)) {
        href = `/admissions/confirmed?search=${encodeURIComponent(q)}`;
      } else if (/^OFF[-_]/i.test(q)) {
        href = `/admissions/offers?search=${encodeURIComponent(q)}`;
      } else {
        // Name / mobile / email / lead number → leads search
        href = `/admissions/leads?search=${encodeURIComponent(q)}`;
      }
    }
    // Soft navigation; refresh so same-path query updates (leads?search=A → B) re-fetch.
    router.push(href);
    router.refresh();
  }

  return (
    <form
      className="flex min-w-0 max-w-[min(100%,16rem)] flex-1 items-center gap-1 sm:max-w-none sm:flex-none"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        const next = String(formData.get("q") ?? query);
        setQuery(next);
        onAdmissionsSearch(next);
      }}
    >
      <label htmlFor="issm-admissions-search" className="sr-only">
        Search leads, applications, offers, admissions
      </label>
      <input
        id="issm-admissions-search"
        name="q"
        type="search"
        placeholder="Lead / App / Name / Mobile"
        className="h-8 w-full min-w-0 rounded border border-[var(--issm-line)] bg-white px-2 text-[11px] text-[var(--issm-ink)] outline-none focus:border-[var(--issm-brand)] sm:w-40 md:w-48"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <button
        type="submit"
        className="h-8 shrink-0 rounded border border-[var(--issm-line)] bg-white px-2 text-[11px] font-bold text-[var(--issm-navy)] hover:border-[var(--issm-brand)]"
      >
        Search
      </button>
    </form>
  );
}

function subscribePlacementsSidebar(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = (event: StorageEvent) => {
    if (event.key === PLACEMENTS_SIDEBAR_COLLAPSED_KEY || event.key === null) {
      onStoreChange();
    }
  };
  const media = window.matchMedia(PLACEMENTS_SIDEBAR_DESKTOP);
  window.addEventListener("storage", handler);
  media.addEventListener("change", onStoreChange);
  return () => {
    window.removeEventListener("storage", handler);
    media.removeEventListener("change", onStoreChange);
  };
}

function getPlacementsSidebarCollapsedSnapshot() {
  if (typeof window === "undefined") return false;
  try {
    if (!window.matchMedia(PLACEMENTS_SIDEBAR_DESKTOP).matches) return false;
    return window.localStorage.getItem(PLACEMENTS_SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function usePlacementsSidebarCollapsed() {
  const collapsed = useSyncExternalStore(
    subscribePlacementsSidebar,
    getPlacementsSidebarCollapsedSnapshot,
    getSidebarCollapsedServerSnapshot,
  );

  function setCollapsed(next: boolean) {
    try {
      window.localStorage.setItem(PLACEMENTS_SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: PLACEMENTS_SIDEBAR_COLLAPSED_KEY,
          newValue: next ? "1" : "0",
        }),
      );
    } catch {
      // ignore
    }
  }

  return [collapsed, setCollapsed] as const;
}

function useAdmissionsSidebarCollapsed() {
  const collapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    getSidebarCollapsedSnapshot,
    getSidebarCollapsedServerSnapshot,
  );

  function setCollapsed(next: boolean) {
    try {
      window.localStorage.setItem(ADMISSIONS_SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: ADMISSIONS_SIDEBAR_COLLAPSED_KEY,
          newValue: next ? "1" : "0",
        }),
      );
    } catch {
      // ignore
    }
  }

  return [collapsed, setCollapsed] as const;
}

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
  breadcrumbs,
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
  chrome?: "default" | "academic-admin";
  suppressPageTitle?: boolean;
  institutionLabel?: string;
  institutionShortName?: string | null;
  breadcrumbs?: IssmBreadcrumb[];
  children: ReactNode;
}) {
  const moduleName = productLabel ?? MODULE_LABEL[module];
  const academicAdminChrome = chrome === "academic-admin";
  const showTitleBlock = !suppressPageTitle;
  const admissionsShell = module === "ADMISSIONS";

  const academicsShell = module === "ACADEMICS";
  const placementsShell = module === "PLACEMENTS" && academicAdminChrome;

  const [navOpen, setNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useAdmissionsSidebarCollapsed();
  const [placementsSidebarCollapsed, setPlacementsSidebarCollapsed] = usePlacementsSidebarCollapsed();
  const placementsCollapsed = placementsShell && placementsSidebarCollapsed;
  const navId = useId();
  const pathname = usePathname();
  const [navPathname, setNavPathname] = useState(pathname);
  if (pathname !== navPathname) {
    setNavPathname(pathname);
    if (navOpen) setNavOpen(false);
  }

  useEffect(() => {
    if (!admissionsShell || !navOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setNavOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [admissionsShell, navOpen]);

  function toggleSidebarCollapsed() {
    setSidebarCollapsed(!sidebarCollapsed);
  }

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

  const brandBlock = (
    <div
      className={
        academicAdminChrome
          ? "issm-brand issm-brand-logo-only"
          : "issm-brand issm-brand-admissions"
      }
    >
      <div className="issm-brand-main min-w-0">
        <IssmLogo variant="sidebar" className="issm-brand-logo" />
        {academicAdminChrome || (admissionsShell && sidebarCollapsed && !navOpen) ? null : (
          <div className="min-w-0">
            <b className="block truncate text-[13px] text-[var(--issm-navy)]">{moduleName}</b>
            <small className="block text-[10px] text-[var(--issm-muted)]">ISSM College OS</small>
          </div>
        )}
      </div>
      {admissionsShell ? (
        <button
          type="button"
          className="issm-drawer-close"
          aria-label="Close navigation"
          onClick={() => setNavOpen(false)}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );

  return (
    <div
      className={shellClass}
      data-nav-open={navOpen ? "true" : "false"}
      data-sidebar-collapsed={
        (admissionsShell && sidebarCollapsed) || placementsCollapsed ? "true" : "false"
      }
    >
      {admissionsShell && navOpen ? (
        <button
          type="button"
          className="issm-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setNavOpen(false)}
        />
      ) : null}
      <aside id={navId} className="issm-sidebar scrollbar-hidden">
        {brandBlock}
        {admissionsShell ? (
          <button
            type="button"
            className="issm-sidebar-collapse"
            onClick={toggleSidebarCollapsed}
            aria-pressed={sidebarCollapsed}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden />
            )}
            <span className="issm-sidebar-collapse-label">
              {sidebarCollapsed ? "Expand" : "Collapse"}
            </span>
          </button>
        ) : null}
        {placementsShell ? (
          <div className="issm-placements-sidebar-toggle-row">
            <button
              type="button"
              className="issm-placements-sidebar-toggle"
              aria-label={placementsCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={placementsCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setPlacementsSidebarCollapsed(!placementsSidebarCollapsed)}
            >
              {placementsCollapsed ? <ChevronRight aria-hidden /> : <ChevronLeft aria-hidden />}
            </button>
          </div>
        ) : null}
        {academicsShell ? (
          <AcademicsSidebarScrollRegion>
            <Suspense fallback={null}>
              <IssmSidebarNav links={sidebarLinks} current={sidebarCurrent} collapsed={false} />
            </Suspense>
          </AcademicsSidebarScrollRegion>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto scrollbar-hidden">
            <Suspense fallback={null}>
              <IssmSidebarNav
                links={sidebarLinks}
                current={sidebarCurrent}
                collapsed={
                  placementsCollapsed || (admissionsShell && sidebarCollapsed && !navOpen)
                }
                onNavigate={() => setNavOpen(false)}
              />
            </Suspense>
          </div>
        )}
        <div className="issm-side-user">
          {placementsCollapsed ? null : !(admissionsShell && sidebarCollapsed && !navOpen) ? (
            <>
              <b className="block truncate text-[11px]">{userName}</b>
              <small className="mb-1 block truncate text-[9px] text-[var(--issm-muted)]">{roleLabel}</small>
              {institutionText ? (
                <small className="mb-2 block truncate text-[9px] text-[var(--issm-muted)]">{institutionText}</small>
              ) : null}
            </>
          ) : (
            <b className="text-[10px]" title={`${userName} · ${roleLabel}`}>
              {userName.slice(0, 1).toUpperCase()}
            </b>
          )}
          {academicAdminChrome ? <SignOutButton compact={placementsCollapsed} /> : null}
        </div>
      </aside>
      <div className="issm-main min-w-0">
        {academicAdminChrome ? null : (
          <header className="issm-topbar">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              {admissionsShell ? (
                <button
                  type="button"
                  className="issm-nav-toggle"
                  aria-expanded={navOpen}
                  aria-controls={navId}
                  aria-label={navOpen ? "Close navigation" : "Open navigation"}
                  onClick={() => setNavOpen((open) => !open)}
                >
                  <Menu className="h-4 w-4" aria-hidden />
                </button>
              ) : null}
              <div className="min-w-0 flex-1">
                {breadcrumbs && breadcrumbs.length > 0 ? (
                  <nav aria-label="Breadcrumb" className="issm-breadcrumb mb-0.5">
                    <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-[10px] text-[var(--issm-muted)]">
                      {breadcrumbs.map((crumb, index) => {
                        const last = index === breadcrumbs.length - 1;
                        return (
                          <li key={`${crumb.label}-${index}`} className="flex items-center gap-1">
                            {index > 0 ? <span aria-hidden>/</span> : null}
                            {crumb.href && !last ? (
                              <Link
                                href={crumb.href}
                                className="font-semibold text-[var(--issm-navy)] no-underline hover:underline"
                              >
                                {crumb.label}
                              </Link>
                            ) : (
                              <span
                                className={last ? "font-semibold text-[var(--issm-ink)]" : undefined}
                              >
                                {crumb.label}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </nav>
                ) : null}
                <p className="m-0 truncate text-base font-bold text-[var(--issm-ink)]">{pageTitle}</p>
                {pageSubtitle ? (
                  <small className="text-[10px] text-[var(--issm-muted)]">{pageSubtitle}</small>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {admissionsShell ? (
                <Suspense fallback={null}>
                  <AdmissionsTopbarSearch />
                </Suspense>
              ) : null}
              <Link
                href="/"
                className="hidden text-[11px] font-bold text-[var(--issm-brand-dark)] hover:underline sm:inline"
              >
                Modules
              </Link>
              <div className="hidden md:block">
                <ModuleSwitcher modules={modules} current={module} />
              </div>
              {headerExtras}
              <div className="hidden text-right text-[10px] leading-tight text-[var(--issm-muted)] lg:block">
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
                showTitleBlock ? "issm-page-head" : "mb-3 flex items-center justify-end"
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
