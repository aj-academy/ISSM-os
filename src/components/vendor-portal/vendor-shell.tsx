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
    <div className="min-h-screen bg-[linear-gradient(180deg,#f7f9fc_0%,#eef3f8_100%)] text-[var(--issm-navy)]">
      <header className="border-b border-[#d7e0ea] bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <IssmLogo variant="login" />
            <div>
              <p className="m-0 text-[10px] uppercase tracking-[0.14em] text-[var(--issm-muted)]">
                Vendor Portal
              </p>
              <p className="m-0 text-sm font-semibold">{vendorName}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-[var(--issm-muted)]">
            <span>{userName}</span>
            <form action={vendorLogoutAction}>
              <button
                type="submit"
                className="rounded-md border border-[#d7e0ea] bg-white px-3 py-1.5 font-semibold text-[var(--issm-navy)]"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap rounded-md px-3 py-2 text-xs font-semibold text-[var(--issm-navy)] no-underline hover:bg-[#eef3f8]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
