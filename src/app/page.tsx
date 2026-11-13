import { isRedirectError } from "next/dist/client/components/redirect-error";
import { redirect } from "next/navigation";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { resolvePostLoginLanding } from "@/server/authz/post-login-landing";
import { requireAuthenticatedUser } from "@/server/authz/require-user";

export const dynamic = "force-dynamic";

/**
 * Role-aware entry. Authenticated users go to their authorized workspace.
 * Everyone else goes to the modern sign-in page. This route never renders
 * the retired three-module selection screen.
 */
export default async function RootEntryPage() {
  if (!isPublicSupabaseConfigured()) {
    redirect("/login");
  }

  try {
    const session = await requireAuthenticatedUser();
    if (session.user.status !== "ACTIVE") {
      redirect("/unauthorized");
    }

    const decision = await resolvePostLoginLanding({
      session,
      nextRaw: "",
      entryModule: "SMART",
    });
    if (decision.kind === "deny" || decision.path === "/" || decision.path.startsWith("/?")) {
      redirect("/unauthorized");
    }
    redirect(decision.path);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect("/login");
  }
}
