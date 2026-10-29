import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { Button } from "@/components/ui/button";
import { OS_MODULES, MODULE_LABEL, parseOsModule } from "@/lib/modules/catalog";

export default async function ModuleDeniedPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string }>;
}) {
  const { module: raw } = await searchParams;
  const moduleCode = parseOsModule(raw);
  const label = moduleCode ? MODULE_LABEL[moduleCode] : "this ISSM module";

  return (
    <main className="issm-login">
      <div className="w-full max-w-lg shrink-0 rounded-2xl border border-border bg-card p-6 sm:p-8">
        <BrandMark />
        <h1 className="mt-6 text-xl font-semibold sm:mt-8 sm:text-2xl">
          You do not have access to this ISSM module.
        </h1>
        <p className="mt-3 text-muted-foreground">
          {moduleCode
            ? `${label} is not assigned to your account.`
            : "That ISSM module is not assigned to your account."}{" "}
          Contact the college administrator if you need access.
        </p>
        <div className="mt-6">
          <Button asChild>
            <Link href="/">Back to Module Selection</Link>
          </Button>
        </div>
        {moduleCode ? (
          <p className="sr-only">
            Denied modules: {OS_MODULES.filter((item) => item === moduleCode).join(", ")}
          </p>
        ) : null}
      </div>
    </main>
  );
}
