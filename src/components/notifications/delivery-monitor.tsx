import { ToastedServerActionForm } from "@/components/feedback/toasted-server-action-form";
import { retryEmailDeliveryAction } from "@/server/actions/notifications";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { staffDeliveryErrorText } from "@/lib/admissions/staff-delivery-error";
import type { DeliveryMonitorSummary, EmailDeliveryAdminRow } from "@/types/notifications";

function humanizeKey(value: string) {
  return value
    .replace(/[._-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function DeliveryMonitor({
  summaries,
  failed,
}: {
  summaries: DeliveryMonitorSummary[];
  failed: EmailDeliveryAdminRow[];
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Events</CardTitle>
          <CardDescription>Recipient counts and delivery totals. Message bodies are not shown.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {summaries.length === 0 ? (
            <p className="text-muted-foreground">No notification events yet.</p>
          ) : (
            summaries.map((row) => (
              <div key={row.eventId} className="rounded-md border border-border p-3">
                <p className="font-medium">{humanizeKey(row.eventKey)}</p>
                <p className="text-muted-foreground">
                  Recipients {row.recipientCount} · queued {row.queued} · accepted {row.accepted} ·
                  delivered {row.delivered} · failed {row.failed} · bounced {row.bounced}
                </p>
              </div>
            ))
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Failed deliveries</CardTitle>
          <CardDescription>Retry uses the same delivery row. Sent or delivered messages cannot be resent.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {failed.length === 0 ? (
            <p className="text-muted-foreground">No failed deliveries.</p>
          ) : (
            failed.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
                <div>
                  <p className="font-medium">{humanizeKey(row.eventKey)}</p>
                  <p className="text-muted-foreground">
                    {humanizeKey(row.status)} · {humanizeKey(row.templateKey)} · {row.toEmail}
                  </p>
                  {staffDeliveryErrorText(null, row.lastErrorMessage) ? (
                    <p className="text-destructive">{staffDeliveryErrorText(null, row.lastErrorMessage)}</p>
                  ) : null}
                </div>
                {row.status === "FAILED" ? (
                  <ToastedServerActionForm action={retryEmailDeliveryAction} success="Retry queued.">
                    <input type="hidden" name="id" value={row.id} />
                    <Button type="submit" size="sm" variant="outline">
                      Retry
                    </Button>
                  </ToastedServerActionForm>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
