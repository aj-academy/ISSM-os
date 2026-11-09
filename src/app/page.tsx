import Link from "next/link";
import { IssmLogo } from "@/components/shared/issm-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { OS_MODULES, MODULE_CTA, MODULE_DESCRIPTION, MODULE_LABEL } from "@/lib/modules/catalog";
import { MODULE_DASHBOARD } from "@/lib/modules/paths";
import { listAuthorizedModules } from "@/server/authz/modules";
import { requireAuthenticatedUser } from "@/server/authz/require-user";

export const dynamic = "force-dynamic";

export default async function ModuleGatewayPage() {
  let authorized = new Set<string>();
  let signedIn = false;
  if (isPublicSupabaseConfigured()) {
    try {
      const session = await requireAuthenticatedUser();
      if (session.user.status === "ACTIVE") {
        signedIn = true;
        authorized = new Set(await listAuthorizedModules(session.user.id));
      }
    } catch {
      signedIn = false;
    }
  }

  return (
    <main className="issm-login scrollbar-hidden">
      <div className="w-full max-w-5xl px-2 py-4 sm:px-4 sm:py-8">
        <div className="mb-8 flex flex-col items-center text-center sm:mb-10">
          <IssmLogo variant="login" />
          <h1 className="mt-5 text-2xl font-bold text-[var(--issm-navy)] sm:mt-6 sm:text-3xl">
            ISSM College OS
          </h1>
          <p className="mt-3 max-w-xl text-sm text-[var(--issm-muted)]">
            {signedIn
              ? "Choose an authorized module to continue."
              : "Sign in with your college email. Your workspace opens from your authorized roles — no role selection required."}
          </p>
          {!signedIn ? (
            <div className="mt-6">
              <Button asChild size="lg">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          ) : null}
        </div>
        <div className="grid gap-4 sm:gap-6 md:grid-cols-3">
          {OS_MODULES.map((moduleCode) => {
            const href = signedIn && authorized.has(moduleCode)
              ? MODULE_DASHBOARD[moduleCode]
              : signedIn
                ? `/modules/denied?module=${moduleCode}`
                : "/login";
            return (
              <Card key={moduleCode}>
                <CardHeader>
                  <CardTitle>{MODULE_LABEL[moduleCode]}</CardTitle>
                  <CardDescription>{MODULE_DESCRIPTION[moduleCode]}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild className="w-full" variant={signedIn ? "default" : "outline"}>
                    <Link href={href}>
                      {signedIn ? MODULE_CTA[moduleCode] : `Sign in · ${MODULE_LABEL[moduleCode]}`}
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </main>
  );
}
