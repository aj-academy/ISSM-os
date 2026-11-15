import Link from "next/link";
import { HistoryBackButton } from "@/components/auth/history-back-button";
import { BrandMark } from "@/components/layout/brand-mark";
import { Button } from "@/components/ui/button";
import { SMART_LOGIN } from "@/lib/modules/paths";

export default function NotFound() {
  return (
    <main className="issm-login">
      <div className="w-full max-w-lg shrink-0 rounded-2xl border border-border bg-card p-6 sm:p-8">
        <BrandMark />
        <h1 className="mt-6 text-xl font-semibold sm:mt-8 sm:text-2xl">Page not found</h1>
        <p className="mt-3 text-muted-foreground">
          That address is not part of ISSM College OS. Check the link, or sign in and open it from your workspace.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <HistoryBackButton />
          <Button asChild>
            <Link href={SMART_LOGIN}>Sign in</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
