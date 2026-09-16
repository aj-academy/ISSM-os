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
  children: ReactNode;
}) {
  const moduleName = productLabel ?? MODULE_LABEL[module];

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
        <IssmSidebarNav links={sidebarLinks} current={sidebarCurrent} />
        <div className="issm-side-user">
          <b className="text-[11px]">{userName}</b>
          <small className="text-[9px] text-[var(--issm-muted)]">{roleLabel}</small>
        </div>
      </aside>
      <div className="issm-main min-w-0">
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
        <div className="issm-content scrollbar-hidden">
          <div className="issm-page-head">
            <h1>{pageTitle}</h1>
            {pageSubtitle ? <p>{pageSubtitle}</p> : null}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
