import { QuickAction } from "@/components/dashboard/quick-action";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function EmptyDashboardState({
  title,
  description,
  actionHref,
  actionLabel,
}: {
  title: string;
  description: string;
  /** Optional next step when the role can act. */
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      {actionHref && actionLabel ? (
        <CardContent>
          <QuickAction href={actionHref} label={actionLabel} />
        </CardContent>
      ) : null}
    </Card>
  );
}
