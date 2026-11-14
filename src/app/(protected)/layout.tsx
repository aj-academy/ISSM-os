import { PlatformResilienceRoot } from "@/components/session/platform-resilience-root";
import { requireActiveUser } from "@/server/authz/require-user";
import { settleRouteAuthFailure } from "@/server/authz/settle-auth-failure";

export const dynamic = "force-dynamic";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let platformRoles: string[] = [];
  try {
    const session = await requireActiveUser();
    platformRoles = session.roles ?? [];
  } catch (error) {
    await settleRouteAuthFailure(error, "SMART");
  }

  return (
    <PlatformResilienceRoot platformRoles={platformRoles} loginScopePath="/login">
      {children}
    </PlatformResilienceRoot>
  );
}
