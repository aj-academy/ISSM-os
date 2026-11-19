"use client";

import type { ReactNode } from "react";
import { Suspense, useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from "lucide-react";
import { IssmLogo } from "@/components/shared/issm-logo";
import { IssmSidebarNav } from "@/components/layout/issm-sidebar-nav";
import { AdmissionsSidebar } from "@/components/admissions/nav/admissions-sidebar";
import { AcademicsSidebarScrollRegion } from "@/components/layout/academics-sidebar-scroll";
import { ModuleSwitcher } from "@/components/layout/module-switcher";
import {
  ShellPageChromeProvider,
  useShellPageChrome,
} from "@/components/layout/shell-page-chrome";
import { SignOutButton } from "@/components/layout/sign-out-button";
import { CampusSelector, CampusViewingBadge } from "@/components/layout/campus-selector";
import { prominentCampusName } from "@/lib/campus/view-context";
import type { CampusView } from "@/lib/campus/view-context";
import { formatInstitutionDisplayLabel } from "@/lib/admissions/institution-display";
import type { OsModule } from "@/lib/modules/catalog";
import type { NavLink } from "@/lib/navigation/types";

export type IssmBreadcrumb = {
  label: string;
  href?: string;
};

const ADMISSIONS_SIDEBAR_COLLAPSED_KEY = "issm.admissions.sidebarCollapsed";
const PLACEMENTS_SIDEBAR_COLLAPSED_KEY = "issm.placements.sidebarCollapsed";
const ACADEMICS_SIDEBAR_COLLAPSED_KEY = "issm.academics.sidebarCollapsed";
const PLACEMENTS_SIDEBAR_DESKTOP = "(min-width: 1025px)";
const ACADEMICS_SIDEBAR_DESKTOP = "(min-width: 1025px)";

function AdmissionsTopbarSearch() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchQueryKey = searchParams.get("search") ?? "";

  return <AdmissionsTopbarSearchFields key={`${pathname}:${searchQueryKey}`} initialQuery={searchQueryKey} />;
}

function AdmissionsTopbarSearchFields({ initialQuery }: { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [mobileOpen, setMobileOpen] = useState(Boolean(initialQuery.trim()));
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
    // Soft navigation only. Avoid full-tree refresh(); URL searchParams already
    // re-render the destination RSC. Same-path query changes still re-fetch via push.
    router.push(href);
  }

  return (
    <div className="issm-adm-search flex min-w-0 shrink-0 items-center justify-end gap-1">
      {!mobileOpen ? (
        <button
          type="button"
          className="issm-adm-search-toggle issm-adm-focus-ring inline-flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[var(--issm-line)] bg-white text-[var(--issm-navy)] hover:border-[var(--issm-brand)] sm:hidden"
          aria-expanded={false}
          aria-controls="issm-admissions-search-panel"
          aria-label="Open search"
          onClick={() => setMobileOpen(true)}
        >
          <Search className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
      <form
        id="issm-admissions-search-panel"
        className={
          mobileOpen
            ? "flex min-w-0 w-full max-w-none flex-1 items-center gap-1 sm:w-auto sm:flex-none"
            : "hidden min-w-0 items-center gap-1 sm:flex sm:flex-none"
        }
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
          className="h-9 w-full min-w-0 rounded border border-[var(--issm-line)] bg-white px-2 text-[11px] text-[var(--issm-ink)] outline-none focus:border-[var(--issm-brand)] sm:h-8 sm:w-40 md:w-48"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          type="submit"
          className="issm-adm-focus-ring h-9 shrink-0 rounded border border-[var(--issm-line)] bg-white px-2 text-[11px] font-bold text-[var(--issm-navy)] hover:border-[var(--issm-brand)] sm:h-8"
        >
          Search
        </button>
        {mobileOpen ? (
          <button
            type="button"
            className="issm-adm-focus-ring inline-flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[var(--issm-line)] bg-white text-[var(--issm-navy)] hover:border-[var(--issm-brand)] sm:hidden"
            aria-label="Close search"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </form>
    </div>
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

function subscribeAcademicsSidebar(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = (event: StorageEvent) => {
    if (event.key === ACADEMICS_SIDEBAR_COLLAPSED_KEY || event.key === null) {
      onStoreChange();
    }
  };
  const media = window.matchMedia(ACADEMICS_SIDEBAR_DESKTOP);
  window.addEventListener("storage", handler);
  media.addEventListener("change", onStoreChange);
  return () => {
    window.removeEventListener("storage", handler);
    media.removeEventListener("change", onStoreChange);
  };
}

function getAcademicsSidebarCollapsedSnapshot() {
  if (typeof window === "undefined") return false;
  try {
    if (!window.matchMedia(ACADEMICS_SIDEBAR_DESKTOP).matches) return false;
    return window.localStorage.getItem(ACADEMICS_SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function getSidebarCollapsedServerSnapshot() {
  return false;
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

function useAcademicsSidebarCollapsed() {
  const collapsed = useSyncExternalStore(
    subscribeAcademicsSidebar,
    getAcademicsSidebarCollapsedSnapshot,
    getSidebarCollapsedServerSnapshot,
  );

  function setCollapsed(next: boolean) {
    try {
      window.localStorage.setItem(ACADEMICS_SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: ACADEMICS_SIDEBAR_COLLAPSED_KEY,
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
  // SSR + first client render stay expanded to avoid hydration mismatch.
  // Preference is applied asynchronously after mount (lint-safe; not sync setState-in-effect).
  const [collapsed, setCollapsedState] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const applyPreference = () => {
      if (cancelled) return;
      try {
        setCollapsedState(window.localStorage.getItem(ADMISSIONS_SIDEBAR_COLLAPSED_KEY) === "1");
      } catch {
        // ignore
      }
    };

    const timeoutId = window.setTimeout(applyPreference, 0);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== ADMISSIONS_SIDEBAR_COLLAPSED_KEY && event.key !== null) return;
      applyPreference();
    };
    window.addEventListener("storage", onStorage);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  function setCollapsed(next: boolean) {
    try {
      window.localStorage.setItem(ADMISSIONS_SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
    setCollapsedState(next);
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
  campusView,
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
  campusView?: CampusView | null;
  children: ReactNode;
}) {
  return (
    <ShellPageChromeProvider>
      <IssmAppShellInner
        module={module}
        productLabel={productLabel}
        pageTitle={pageTitle}
        pageSubtitle={pageSubtitle}
        userName={userName}
        roleLabel={roleLabel}
        sidebarLinks={sidebarLinks}
        sidebarCurrent={sidebarCurrent}
        modules={modules}
        headerExtras={headerExtras}
        chrome={chrome}
        suppressPageTitle={suppressPageTitle}
        institutionLabel={institutionLabel}
        institutionShortName={institutionShortName}
        breadcrumbs={breadcrumbs}
        campusView={campusView}
      >
        {children}
      </IssmAppShellInner>
    </ShellPageChromeProvider>
  );
}

function IssmAppShellInner({
  module,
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
  campusView,
  children,
}: {
  module: OsModule;
  /** Accepted for API compatibility; module title is shown in page chrome only. */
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
  campusView?: CampusView | null;
  children: ReactNode;
}) {
  const pageChrome = useShellPageChrome()?.chrome;
  const resolvedTitle = pageChrome?.pageTitle ?? pageTitle;
  const resolvedSubtitle = pageChrome?.pageSubtitle ?? pageSubtitle;
  const resolvedBreadcrumbs = pageChrome?.breadcrumbs ?? breadcrumbs;
  const resolvedInstitutionLabel = pageChrome?.institutionLabel ?? institutionLabel;
  const resolvedInstitutionShortName =
    pageChrome?.institutionShortName !== undefined
      ? pageChrome.institutionShortName
      : institutionShortName;

  const academicAdminChrome = chrome === "academic-admin";
  const showTitleBlock = !suppressPageTitle;
  const selectorView = campusView?.interaction === "selector" ? campusView : null;
  const indicatorName =
    campusView?.interaction === "indicator"
      ? prominentCampusName(campusView.selected)
      : null;
  /**
   * Campus Viewing is an Academics/ops campus boundary, not an Admissions
   * university destination filter. Admissions and Placements are institution-wide.
   */
  const showCampusViewingBadge =
    Boolean(indicatorName) && module !== "PLACEMENTS" && module !== "ADMISSIONS";
  const admissionsShell = module === "ADMISSIONS";
  /** Admissions uses logo-only sidebar branding (module name lives in the topbar). */
  const logoOnlyBrand = academicAdminChrome || admissionsShell;

  const academicsShell = module === "ACADEMICS";
  const placementsShell = module === "PLACEMENTS" && academicAdminChrome;

  const [navOpen, setNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useAdmissionsSidebarCollapsed();
  const [placementsSidebarCollapsed, setPlacementsSidebarCollapsed] = usePlacementsSidebarCollapsed();
  const [academicsSidebarCollapsed, setAcademicsSidebarCollapsed] = useAcademicsSidebarCollapsed();
  const placementsCollapsed = placementsShell && placementsSidebarCollapsed;
  const academicsCollapsed = academicsShell && academicsSidebarCollapsed;
  const navId = useId();
  const pathname = usePathname();
  const [navPathname, setNavPathname] = useState(pathname);
  if (pathname !== navPathname) {
    setNavPathname(pathname);
    if (navOpen) setNavOpen(false);
  }

  const effectiveCollapsed = admissionsShell && sidebarCollapsed;
  /** Desktop collapse must not shrink the mobile drawer; expand labels while open. */
  const drawerExpanded = navOpen;
  const academicsNavCollapsed = academicsCollapsed && !drawerExpanded;
  const placementsNavCollapsed = placementsCollapsed && !drawerExpanded;

  useEffect(() => {
    if (!navOpen) return;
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
  }, [navOpen]);

  function toggleSidebarCollapsed() {
    setSidebarCollapsed(!sidebarCollapsed);
  }

  function closeNav() {
    setNavOpen(false);
  }

  function toggleNav() {
    setNavOpen((open) => !open);
  }

  const hasModuleSwitcher = modules.some((moduleCode) => moduleCode !== module);
  const showCampusStripBadge = showCampusViewingBadge && Boolean(indicatorName);

  const navToggleButton = (
    <button
      type="button"
      className="issm-nav-toggle"
      aria-expanded={navOpen}
      aria-controls={navId}
      aria-label={navOpen ? "Close navigation" : "Open navigation"}
      onClick={toggleNav}
    >
      <Menu className="h-4 w-4" aria-hidden />
    </button>
  );

  const institutionText = formatInstitutionDisplayLabel(
    resolvedInstitutionLabel,
    resolvedInstitutionShortName,
  );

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
        logoOnlyBrand
          ? "issm-brand issm-brand-logo-only"
          : "issm-brand issm-brand-admissions"
      }
      data-issm-brand="institution"
    >
      <div className="issm-brand-main min-w-0">
        <span className="issm-brand-logo-frame">
          <IssmLogo variant="sidebar" className="issm-brand-logo" />
        </span>
      </div>
      <button
        type="button"
        className="issm-drawer-close"
        aria-label="Close navigation"
        onClick={closeNav}
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );

  return (
    <div
      className={shellClass}
      data-nav-open={navOpen ? "true" : "false"}
      data-sidebar-collapsed={
        effectiveCollapsed || placementsCollapsed || academicsCollapsed ? "true" : "false"
      }
    >
      {navOpen ? (
        <button
          type="button"
          className="issm-nav-backdrop"
          aria-label="Dismiss navigation overlay"
          onClick={closeNav}
        />
      ) : null}
      <aside id={navId} className="issm-sidebar scrollbar-hidden">
        {brandBlock}
        {admissionsShell ? (
          <button
            type="button"
            className="issm-sidebar-collapse issm-adm-shell-collapse"
            onClick={toggleSidebarCollapsed}
            aria-pressed={effectiveCollapsed}
            aria-label={effectiveCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={effectiveCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {effectiveCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden />
            )}
          </button>
        ) : null}
        {selectorView && !admissionsShell ? (
          <Suspense fallback={null}>
            <CampusSelector view={selectorView} />
          </Suspense>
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
          <div className="issm-academics-sidebar-toggle-row">
            <button
              type="button"
              className="issm-academics-sidebar-toggle"
              aria-label={academicsCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={academicsCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setAcademicsSidebarCollapsed(!academicsSidebarCollapsed)}
            >
              {academicsCollapsed ? <ChevronRight aria-hidden /> : <ChevronLeft aria-hidden />}
            </button>
          </div>
        ) : null}
        {academicsShell ? (
          <AcademicsSidebarScrollRegion>
            <Suspense fallback={null}>
              <IssmSidebarNav
                links={sidebarLinks}
                current={sidebarCurrent}
                collapsed={academicsNavCollapsed}
                accordionGroups
                onNavigate={closeNav}
              />
            </Suspense>
          </AcademicsSidebarScrollRegion>
        ) : admissionsShell ? (
          <div className="min-h-0 flex-1 overflow-hidden">
            <Suspense fallback={null}>
              <AdmissionsSidebar
                embedded
                links={sidebarLinks}
                current={sidebarCurrent}
                userName={userName}
                roleLabel={roleLabel}
                institutionLabel={resolvedInstitutionLabel}
                institutionShortName={resolvedInstitutionShortName}
                previewCollapsed={effectiveCollapsed && !drawerExpanded}
                onNavigate={closeNav}
                footer={
                  <div className="mt-2">
                    <SignOutButton compact={effectiveCollapsed && !drawerExpanded} />
                  </div>
                }
              />
            </Suspense>
          </div>
        ) : (
          <div
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain scrollbar-hidden"
            data-issm-sidebar-scroll="module"
          >
            <Suspense fallback={null}>
              <IssmSidebarNav
                links={sidebarLinks}
                current={sidebarCurrent}
                collapsed={placementsNavCollapsed}
                accordionGroups={placementsShell}
                onNavigate={closeNav}
              />
            </Suspense>
          </div>
        )}
        {admissionsShell ? null : (
          <div className="issm-side-user">
            {!drawerExpanded && (placementsCollapsed || academicsCollapsed) ? null : (
              <>
                <b className="block truncate text-[11px]">{userName}</b>
                <small className="mb-1 block truncate text-[9px] text-[var(--issm-muted)]">{roleLabel}</small>
                {institutionText ? (
                  <small className="mb-2 block truncate text-[9px] text-[var(--issm-muted)]">{institutionText}</small>
                ) : null}
              </>
            )}
            {academicAdminChrome ? (
              <SignOutButton
                compact={!drawerExpanded && (placementsCollapsed || academicsCollapsed)}
              />
            ) : null}
          </div>
        )}
      </aside>
      <div className="issm-main min-w-0">
        {academicAdminChrome && (showCampusStripBadge || hasModuleSwitcher) ? (
          <div className="issm-campus-indicator flex shrink-0 flex-wrap items-center justify-end gap-3 border-b border-[var(--issm-line)] bg-white px-4 py-2">
            {hasModuleSwitcher ? (
              <div data-testid="module-switcher-bar">
                <ModuleSwitcher modules={modules} current={module} roleLabel={roleLabel} />
              </div>
            ) : null}
            {showCampusStripBadge && indicatorName ? (
              <div data-testid="campus-indicator">
                <CampusViewingBadge name={indicatorName} />
              </div>
            ) : null}
          </div>
        ) : null}
        {academicAdminChrome ? (
          <header className="issm-mobile-topbar">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {navToggleButton}
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-sm font-bold text-[var(--issm-ink)]">{resolvedTitle}</p>
                {resolvedSubtitle ? (
                  <small className="block truncate text-[10px] text-[var(--issm-muted)]">
                    {resolvedSubtitle}
                  </small>
                ) : null}
              </div>
            </div>
            {hasModuleSwitcher || (showCampusStripBadge && indicatorName) ? (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                {hasModuleSwitcher ? (
                  <ModuleSwitcher modules={modules} current={module} roleLabel={roleLabel} />
                ) : null}
                {showCampusStripBadge && indicatorName ? (
                  <CampusViewingBadge name={indicatorName} />
                ) : null}
              </div>
            ) : null}
          </header>
        ) : null}
        {academicAdminChrome ? null : (
          <header className="issm-topbar">
            <div className="issm-topbar-primary flex min-w-0 flex-1 items-center gap-2">
              {navToggleButton}
              <div className="min-w-0 flex-1 overflow-hidden">
                {resolvedBreadcrumbs && resolvedBreadcrumbs.length > 0 ? (
                  <nav aria-label="Breadcrumb" className="issm-breadcrumb mb-0.5 min-w-0">
                    <ol className="m-0 flex list-none flex-nowrap items-center gap-1 overflow-x-auto p-0 text-[10px] text-[var(--issm-muted)] scrollbar-hidden">
                      {resolvedBreadcrumbs.map((crumb, index) => {
                        const last = index === resolvedBreadcrumbs.length - 1;
                        return (
                          <li
                            key={`${crumb.label}-${index}`}
                            className="flex shrink-0 items-center gap-1"
                          >
                            {index > 0 ? <span aria-hidden>/</span> : null}
                            {crumb.href && !last ? (
                              <Link
                                href={crumb.href}
                                className="max-w-[10rem] truncate font-semibold text-[var(--issm-navy)] no-underline hover:underline"
                              >
                                {crumb.label}
                              </Link>
                            ) : (
                              <span
                                className={
                                  last
                                    ? "max-w-[12rem] truncate font-semibold text-[var(--issm-ink)]"
                                    : "max-w-[10rem] truncate"
                                }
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
                <p className="m-0 truncate text-base font-bold text-[var(--issm-ink)]">
                  {resolvedTitle}
                </p>
                {resolvedSubtitle ? (
                  <small className="block truncate text-[10px] text-[var(--issm-muted)]">
                    {resolvedSubtitle}
                  </small>
                ) : null}
              </div>
            </div>
            <div className="issm-topbar-actions flex min-w-0 shrink-0 flex-nowrap items-center justify-end gap-2">
              {showCampusViewingBadge && indicatorName ? (
                <CampusViewingBadge name={indicatorName} />
              ) : null}
              {admissionsShell ? (
                <Suspense fallback={null}>
                  <AdmissionsTopbarSearch />
                </Suspense>
              ) : null}
              {admissionsShell && pathname === "/admissions/dashboard" ? null : (
                <div
                  className={
                    roleLabel === "Student"
                      ? "shrink-0"
                      : "hidden shrink-0 md:block"
                  }
                >
                  <ModuleSwitcher
                    modules={modules}
                    current={module}
                    roleLabel={roleLabel}
                  />
                </div>
              )}
              {headerExtras}
              {!admissionsShell ? (
                <>
                  <div className="hidden text-right text-[10px] leading-tight text-[var(--issm-muted)] lg:block">
                    <div className="font-semibold text-[var(--issm-ink)]">{userName}</div>
                    <div>{roleLabel}</div>
                  </div>
                  <SignOutButton />
                </>
              ) : null}
            </div>
            {admissionsShell && institutionText ? (
              <div
                className="issm-topbar-institution min-w-0"
                title={institutionText}
                data-testid="admissions-topbar-institution"
              >
                <span className="block truncate text-[10px] font-medium text-[var(--issm-muted)]">
                  {institutionText}
                </span>
              </div>
            ) : null}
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
                  <h1>{resolvedTitle}</h1>
                  {resolvedSubtitle ? <p>{resolvedSubtitle}</p> : null}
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
