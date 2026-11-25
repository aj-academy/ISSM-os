import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BriefcaseBusiness, GraduationCap } from "lucide-react";
import { SignOutButton } from "@/components/layout/sign-out-button";
import { IssmLogo } from "@/components/shared/issm-logo";
import { MODULE_CTA, MODULE_DESCRIPTION, MODULE_LABEL } from "@/lib/modules/catalog";
import { resolveUserLandingDestinations } from "@/server/authz/post-login-landing";
import { requireActiveUser } from "@/server/authz/require-user";
import { settleRouteAuthFailure } from "@/server/authz/settle-auth-failure";

export const dynamic = "force-dynamic";

export default async function StudentModuleSelectPage() {
  const session = await requireActiveUser().catch((error) =>
    settleRouteAuthFailure(error, "SMART"),
  );
  const { isGlobalSuperAdmin, destinations } = await resolveUserLandingDestinations(session);

  if (isGlobalSuperAdmin) {
    redirect("/super-admin/dashboard");
  }

  if (destinations.length === 0) {
    redirect("/access-pending");
  }

  if (destinations.length === 1) {
    redirect(destinations[0]!.path);
  }

  return (
    <main className="issm-login" data-testid="student-module-select">
      <div className="w-full max-w-2xl rounded-2xl border border-[var(--issm-line)] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <IssmLogo variant="login" />
          <SignOutButton />
        </div>

        <p className="m-0 text-xs font-medium uppercase tracking-wider text-[var(--issm-muted)]">
          ISSM College OS
        </p>
        <h1 className="m-0 mt-1 text-2xl font-bold text-[var(--issm-navy)]">
          Choose your workspace
        </h1>
        <p className="mt-2 text-sm text-[var(--issm-muted)]">
          Signed in as <span className="font-semibold text-[var(--issm-ink)]">{session.user.full_name}</span>.
          Select an authorized module to continue. You can switch between them anytime from the top bar.
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {destinations.map((dest) => {
            const isPlacements = dest.module === "PLACEMENTS";
            const Icon = isPlacements ? BriefcaseBusiness : GraduationCap;
            return (
              <Link
                key={dest.module}
                href={dest.path}
                data-testid={`module-choice-${dest.module.toLowerCase()}`}
                className="group flex flex-col justify-between rounded-xl border border-[var(--issm-line)] bg-[var(--issm-bg)] p-5 no-underline transition-colors hover:border-[var(--issm-navy)] hover:bg-white"
              >
                <div>
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--issm-navy)] text-white">
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                  <h2 className="m-0 mt-4 text-lg font-bold text-[var(--issm-navy)]">
                    {MODULE_LABEL[dest.module]}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--issm-muted)]">
                    {MODULE_DESCRIPTION[dest.module]}
                  </p>
                </div>

                <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--issm-brand-dark)] group-hover:underline">
                  {MODULE_CTA[dest.module]}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </main>
  );
}
