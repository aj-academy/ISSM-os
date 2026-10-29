import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { Button } from "@/components/ui/button";

export default function UnauthorizedPage() {
  return (
    <main className="issm-login">
      <div className="w-full max-w-lg shrink-0 rounded-2xl border border-border bg-card p-6 sm:p-8">
        <BrandMark />
        <h1 className="mt-6 text-xl font-semibold sm:mt-8 sm:text-2xl">Access denied</h1>
        <p className="mt-3 text-muted-foreground">
          You do not have permission to open that page. If you believe this is
          a mistake, contact the college administrator.
        </p>
        <div className="mt-6">
          <Button asChild>
            <Link href="/">Return home</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
