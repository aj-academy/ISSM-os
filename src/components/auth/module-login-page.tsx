import Link from "next/link";
import { Suspense } from "react";
import { LoginForm, type LoginModule } from "@/components/auth/login-form";
import { IssmLogo } from "@/components/shared/issm-logo";
import type { OsModule } from "@/lib/modules/catalog";
import { MODULE_LABEL } from "@/lib/modules/catalog";

export function ModuleLoginPage({
  module,
  label,
}: {
  module: LoginModule;
  label?: string;
}) {
  const heading =
    label ??
    (module === "GLOBAL" ? "Global Super Admin" : MODULE_LABEL[module as OsModule]);

  return (
    <main className="issm-login scrollbar-hidden">
      <div className="issm-login-card">
        <div className="mb-5 flex justify-center">
          <IssmLogo variant="login" />
        </div>
        <p className="m-0 text-xs text-[var(--issm-muted)]">ISSM College OS</p>
        <h1 className="m-0 mt-2 text-[22px] font-bold text-[var(--issm-navy)]">{heading}</h1>
        <h2 className="sr-only">Sign in</h2>
        <p className="issm-login-sub mb-6 mt-2 text-xs text-[var(--issm-muted)]">
          Sign in with your college account. Accounts are created by administrators only.
        </p>
        <Suspense>
          <LoginForm module={module} />
        </Suspense>
        <p className="issm-login-credit mt-5 text-[10px] text-[#98a2b3]">
          <Link href="/" className="font-extrabold text-[var(--issm-brand-dark)] no-underline hover:underline">
            Back to Module Selection
          </Link>
        </p>
      </div>
    </main>
  );
}
