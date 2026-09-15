import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { ModuleSwitcher } from "@/components/layout/module-switcher";
import { SignOutButton } from "@/components/layout/sign-out-button";
import { guardModuleRoute } from "@/server/authz/guard-route";
import { listAuthorizedModules } from "@/server/authz/modules";

export default async function AdmissionsDashboardPage() {
  const session = await guardModuleRoute("ADMISSIONS");
  const modules = await listAuthorizedModules(session.user.id);

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4">
          <BrandMark product="Admissions" />
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              Module Selection
            </Link>
            <ModuleSwitcher modules={modules} current="ADMISSIONS" />
            <SignOutButton />
          </div>
        </div>
      </header>
      <div className="mx-auto w-full max-w-6xl px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">Admissions</h1>
        <p className="mt-4 text-muted-foreground">Admissions module is being developed.</p>
        <Link href="/" className="mt-6 mr-4 inline-block text-sm underline-offset-4 hover:underline">
          Back to Module Selection
        </Link>
      </div>
    </main>
  );
}
