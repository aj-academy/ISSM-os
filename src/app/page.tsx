import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/layout/brand-mark";
import { Button } from "@/components/ui/button";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { requireAuthenticatedUser } from "@/server/authz/require-user";
import { pickLandingPath } from "@/types/roles";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (isPublicSupabaseConfigured()) {
    try {
      const session = await requireAuthenticatedUser();
      if (session.user.status === "ACTIVE") {
        redirect(pickLandingPath(session.roles));
      }
    } catch {
      // Unauthenticated visitors see the public landing page.
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-8 shadow-sm">
        <BrandMark />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">
          Academic Operations
        </h1>
        <p className="mt-3 text-muted-foreground">
          Sign in to see the work assigned to your role. Student, faculty, and
          coordinator access is granted by the college administrator.
        </p>
        <div className="mt-8">
          <Button asChild className="w-full sm:w-auto">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
