import { isRedirectError } from "next/dist/client/components/redirect-error";
import Link from "next/link";
import { redirect } from "next/navigation";
import { IssmLogo } from "@/components/shared/issm-logo";
import { Button } from "@/components/ui/button";
import { isAppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { SMART_LOGIN } from "@/lib/modules/paths";
import { resolvePostLoginLanding } from "@/server/authz/post-login-landing";
import { requireAuthenticatedUser } from "@/server/authz/require-user";

export const dynamic = "force-dynamic";

function PublicLanding() {
  return (
    <main className="issm-login issm-login--public">
      <div className="issm-login-hero">
        <IssmLogo variant="login" />
        <h1 className="m-0 text-2xl font-bold text-[var(--issm-navy)] sm:text-3xl">
          ISSM College OS
        </h1>
        <Button asChild size="lg">
          <Link href={SMART_LOGIN}>Sign in</Link>
        </Button>
      </div>
    </main>
  );
}

/**
 * Signed-out visitors see the public landing.
 * Signed-in visitors go straight to their workspace.
 * The three-module chooser is retired and must not render.
 */
export default async function HomePage() {
  if (!isPublicSupabaseConfigured()) {
    return <PublicLanding />;
  }

  try {
    const session = await requireAuthenticatedUser();
    if (session.user.status !== "ACTIVE") {
      redirect("/unauthorized");
    }
    const decision = await resolvePostLoginLanding({
      session,
      entryModule: "SMART",
      nextRaw: "",
    });
    if (decision.kind === "redirect" && decision.path && decision.path !== "/") {
      redirect(decision.path);
    }
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error && typeof error === "object" && "digest" in error) {
      const digest = String((error as { digest?: unknown }).digest ?? "");
      if (digest.includes("NEXT_REDIRECT")) throw error;
    }
    if (isAppError(error) && error.code === "FORBIDDEN") redirect("/unauthorized");
    return <PublicLanding />;
  }

  redirect("/access-pending");
}
