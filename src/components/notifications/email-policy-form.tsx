import { ToastedServerActionForm } from "@/components/feedback/toasted-server-action-form";
import { updateEmailPolicyAction } from "@/server/actions/notifications";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ACTIVE_EMAIL_EVENT_KEYS, type ActiveEmailEventKey } from "@/types/notifications";

const LABELS: Record<ActiveEmailEventKey, string> = {
  TIMETABLE_CREATED: "Timetable published",
  TIMETABLE_UPDATED: "Timetable updated",
  TIMETABLE_CANCELLED: "Class cancelled",
  TIMETABLE_RESCHEDULED: "Class rescheduled",
  ASSESSMENT_CREATED: "Assessment scheduled",
  ASSESSMENT_UPDATED: "Assessment updated / cancelled",
  ANNOUNCEMENT_PUBLISHED: "Announcement published (when audience supported)",
};

export function EmailPolicyForm({ policy }: { policy: Record<ActiveEmailEventKey, boolean> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Email event policy</CardTitle>
        <CardDescription>
          In-app notifications stay on. Email is off by default until DEC-08 is decided. Provider keys are not shown here.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ToastedServerActionForm action={updateEmailPolicyAction} success="Email policy saved." className="space-y-4">
          {ACTIVE_EMAIL_EVENT_KEYS.map((key) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={key} defaultChecked={policy[key]} />
              {LABELS[key]}
            </label>
          ))}
          <Button type="submit">Save email policy</Button>
        </ToastedServerActionForm>
      </CardContent>
    </Card>
  );
}
