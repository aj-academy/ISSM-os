import Link from "next/link";
import type { ReactNode } from "react";
import { IssmLogo } from "@/components/shared/issm-logo";
import { vendorLogoutAction } from "@/server/auth/vendor-actions";

const NAV = [
  { href: "/vendor/dashboard", label: "Dashboard" },
  { href: "/vendor/leads/new", label: "Add Lead" },
  { href: "/vendor/import", label: "Bulk Upload" },
  { href: "/vendor/leads", label: "My Leads" },
  { href: "/vendor/duplicates", label: "Duplicates" },
  { href: "/vendor/profile", label: "Profile" },
] as const;

export function VendorShell({
  vendorName,
  userName,
  children,
}: {
  vendorName: string;
  userName: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen min-w-0 bg-[linear-gradient(180deg,#f7f9fc_0%,#eef3f8_100%)] text-[var(--issm-navy)]">
      <header className="border-b border-[#d7e0ea] bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <IssmLogo variant="login" />
            <div className="min-w-0">
              <p className="m-0 text-[10px] uppercase tracking-[0.14em] text-[var(--issm-muted)]">
                Vendor Portal
              </p>
              <p className="m-0 truncate text-sm font-semibold">{vendorName}</p>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-3 text-xs text-[var(--issm-muted)]">
            <span className="max-w-[9rem] truncate sm:max-w-[16rem]">{userName}</span>
            <form action={vendorLogoutAction}>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center rounded-md border border-[#d7e0ea] bg-white px-3 font-semibold text-[var(--issm-navy)]"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
        <nav
          aria-label="Vendor"
          className="mx-auto flex max-w-6xl flex-wrap gap-1 px-3 pb-2"
        >
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-xs font-semibold text-[var(--issm-navy)] no-underline hover:bg-[#eef3f8]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto min-w-0 max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
