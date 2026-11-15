import Link from "next/link";
import { HistoryBackButton } from "@/components/auth/history-back-button";
import { BrandMark } from "@/components/layout/brand-mark";
import { Button } from "@/components/ui/button";

export function AccessRecovery({
  title,
  description,
  dashboardHref,
}: {
  title: string;
  description: string;
  dashboardHref: string | null;
}) {
  const signIn = !dashboardHref || dashboardHref === "/login" || dashboardHref.endsWith("/login");
  return (
    <main className="issm-login">
      <div className="w-full max-w-lg shrink-0 rounded-2xl border border-border bg-card p-6 sm:p-8">
        <BrandMark />
        <h1 className="mt-6 text-xl font-semibold sm:mt-8 sm:text-2xl">{title}</h1>
        <p className="mt-3 text-muted-foreground">{description}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <HistoryBackButton />
          {dashboardHref ? (
            <Button asChild>
              <Link href={dashboardHref}>{signIn ? "Sign in" : "Go to your dashboard"}</Link>
            </Button>
          ) : null}
        </div>
      </div>
    </main>
  );
}
