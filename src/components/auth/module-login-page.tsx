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
    (module === "GLOBAL"
      ? "Global Super Admin"
      : module === "SMART"
        ? "Sign in"
        : MODULE_LABEL[module as OsModule]);

  const subcopy =
    module === "SMART"
      ? "Sign in with your college email or short username and password. Your workspace opens automatically from your authorized roles."
      : module === "GLOBAL"
        ? "Sign in with your Global Super Admin email and password. Accounts are created by administrators only."
        : "Sign in with your college email or short username and password. Accounts are created by administrators only.";

  return (
    <main className="issm-login">
      <div className="issm-login-card">
        <div className="mb-5 flex justify-center">
          <IssmLogo variant="login" />
        </div>
        <p className="m-0 text-xs text-[var(--issm-muted)]">ISSM College OS</p>
        <h1 className="m-0 mt-2 text-[22px] font-bold text-[var(--issm-navy)]">{heading}</h1>
        <h2 className="sr-only">Sign in</h2>
        <p className="issm-login-sub mt-2 text-xs text-[var(--issm-muted)]">{subcopy}</p>
        <Suspense>
          <LoginForm module={module} />
        </Suspense>
        {module === "SMART" ? null : (
          <p className="issm-login-credit mt-5 text-[10px] text-[#98a2b3]">
            <Link
              href="/login"
              className="font-extrabold text-[var(--issm-brand-dark)] no-underline hover:underline"
            >
              Main sign-in
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}
