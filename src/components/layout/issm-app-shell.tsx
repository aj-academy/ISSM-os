"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { IssmLogo } from "@/components/shared/issm-logo";
import { IssmSidebarNav } from "@/components/layout/issm-sidebar-nav";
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
  children: ReactNode;
}) {
  const moduleName = productLabel ?? MODULE_LABEL[module];
  const academicAdminChrome = chrome === "academic-admin";

  return (
    <div className="issm-shell scrollbar-hidden">
      <aside className="issm-sidebar scrollbar-hidden">
        <div className="issm-brand">
          <IssmLogo variant="sidebar" />
          <div>
            <b className="block text-[var(--issm-navy)]">{moduleName}</b>
            <small className="text-[10px] text-[var(--issm-muted)]">ISSM College OS</small>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto scrollbar-hidden">
          <IssmSidebarNav links={sidebarLinks} current={sidebarCurrent} />
        </div>
        <div className="issm-side-user">
          <b className="text-[11px]">{userName}</b>
          <small className="mb-2 block text-[9px] text-[var(--issm-muted)]">{roleLabel}</small>
          {academicAdminChrome ? <SignOutButton /> : null}
        </div>
      </aside>
      <div className="issm-main min-w-0">
        {academicAdminChrome ? null : (
          <header className="issm-topbar">
            <div>
              <p className="m-0 text-base font-bold text-[var(--issm-ink)]">{pageTitle}</p>
              {pageSubtitle ? (
                <small className="text-[10px] text-[var(--issm-muted)]">{pageSubtitle}</small>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/" className="text-[11px] font-bold text-[var(--issm-brand-dark)] hover:underline">
                Modules
              </Link>
              <ModuleSwitcher modules={modules} current={module} />
              {headerExtras}
              <SignOutButton />
            </div>
          </header>
        )}
        <div className="issm-content scrollbar-hidden">
          <div className="issm-page-head">
            <div>
              <h1>{pageTitle}</h1>
              {pageSubtitle ? <p>{pageSubtitle}</p> : null}
            </div>
            {academicAdminChrome && headerExtras ? (
              <div className="flex items-center gap-2">{headerExtras}</div>
            ) : null}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
