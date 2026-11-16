import { MoodCheckinHistory } from "@/components/wellbeing/mood-checkin-history";
import { settleRouteAuthFailure } from "@/server/authz/settle-auth-failure";
import { listOwnStaffMoodHistory } from "@/server/services/wellbeing/mood-checkin";

export const dynamic = "force-dynamic";

export default async function AccountWellbeingPage() {
  try {
    const listed = await listOwnStaffMoodHistory();
    return (
      <MoodCheckinHistory
        items={listed.items}
        timeZone={listed.timeZone}
        statusMessage={listed.message}
      />
    );
  } catch (error) {
    await settleRouteAuthFailure(error, "SMART");
  }
}
