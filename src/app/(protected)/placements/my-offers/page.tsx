import { DashboardShell } from "@/components/layout/dashboard-shell";
import { StudentMyOffersWorkspace } from "@/components/placement/student-my-offers-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listStudentOwnPlacementOffers } from "@/server/services/placement/offers";
import type { PlacementStudentOfferItem } from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsMyOffersPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let rows: PlacementStudentOfferItem[] = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      rows = await listStudentOwnPlacementOffers();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Offers could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My offers"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="my-offers"
      module="PLACEMENTS"
      pageSubtitle="Review and respond to your placement offers"
    >
      <StudentMyOffersWorkspace rows={rows} configured={configured} loadError={loadError} />
    </DashboardShell>
  );
}
