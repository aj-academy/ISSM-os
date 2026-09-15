import type { ReactNode } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { ModuleSwitcher } from "@/components/layout/module-switcher";
import { SignOutButton } from "@/components/layout/sign-out-button";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { listAuthorizedModules } from "@/server/authz/modules";
import { requireActiveUser } from "@/server/authz/require-user";

export async function DashboardShell({
  title,
  roleLabel,
  userName,
  nav,
  children,
}: {
  title: string;
  roleLabel: string;
  userName: string;
  nav?: ReactNode;
  children?: ReactNode;
}) {
  let modules: Awaited<ReturnType<typeof listAuthorizedModules>> = [];
  try {
    const session = await requireActiveUser();
    modules = await listAuthorizedModules(session.user.id);
  } catch {
    modules = [];
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-8">
            <BrandMark product="Academic Operations" />
            {nav}
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              Module Selection
            </Link>
            <ModuleSwitcher modules={modules} current="ACADEMICS" />
            <NotificationBell roleLabel={roleLabel} />
            <div className="text-right">
              <p className="text-sm font-medium">{userName}</p>
              <p className="text-xs text-muted-foreground">{roleLabel}</p>
            </div>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}
