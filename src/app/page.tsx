import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { OS_MODULES, MODULE_CTA, MODULE_DESCRIPTION, MODULE_LABEL } from "@/lib/modules/catalog";
import { MODULE_DASHBOARD, MODULE_LOGIN } from "@/lib/modules/paths";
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
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col justify-center px-4 py-12">
      <div className="mb-10 max-w-2xl">
        <BrandMark />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">ISSM College OS</h1>
        <p className="mt-3 text-muted-foreground">
          Choose a module to continue. Access is granted by the college administrator.
        </p>
      </div>
      <div className="grid gap-6 md:grid-cols-3">
        {OS_MODULES.map((moduleCode) => {
          const href = signedIn && authorized.has(moduleCode)
            ? MODULE_DASHBOARD[moduleCode]
            : signedIn
              ? `/modules/denied?module=${moduleCode}`
              : MODULE_LOGIN[moduleCode];
          return (
            <Card key={moduleCode}>
              <CardHeader>
                <CardTitle>{MODULE_LABEL[moduleCode]}</CardTitle>
                <CardDescription>{MODULE_DESCRIPTION[moduleCode]}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="w-full">
                  <Link href={href}>{MODULE_CTA[moduleCode]}</Link>
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </main>
  );
}
