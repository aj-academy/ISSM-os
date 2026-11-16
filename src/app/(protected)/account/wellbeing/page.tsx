import { MoodCheckinHistory } from "@/components/wellbeing/mood-checkin-history";
import { isStaffMoodCheckinEnabled } from "@/lib/wellbeing/staff-mood-feature";
import { settleRouteAuthFailure } from "@/server/authz/settle-auth-failure";
import { listOwnStaffMoodHistory } from "@/server/services/wellbeing/mood-checkin";

export const dynamic = "force-dynamic";

export default async function AccountWellbeingPage() {
  if (!isStaffMoodCheckinEnabled()) {
    return (
      <MoodCheckinHistory
        items={[]}
        timeZone="Asia/Kolkata"
        statusMessage="Staff mood check-in is disabled until authorized activation."
      />
    );
  }

  let listed: Awaited<ReturnType<typeof listOwnStaffMoodHistory>>;
  try {
    listed = await listOwnStaffMoodHistory();
  } catch (error) {
    return settleRouteAuthFailure(error, "SMART");
  }

  return (
    <MoodCheckinHistory
      items={listed.items}
      timeZone={listed.timeZone}
      statusMessage={listed.message}
    />
  );
}
