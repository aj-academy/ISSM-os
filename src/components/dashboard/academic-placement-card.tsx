import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AcademicPlacementDto } from "@/types/dashboard";

export function AcademicPlacementCard({
  placement,
  emptyTitle,
  emptyDescription,
}: {
  placement: AcademicPlacementDto | null;
  emptyTitle: string;
  emptyDescription: string;
}) {
  if (!placement) {
    return (
      <Card>
        <CardHeader className="space-y-1 p-4">
          <CardTitle className="text-base">{emptyTitle}</CardTitle>
          <CardDescription>{emptyDescription}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="space-y-1 p-4 pb-2">
        <CardTitle className="text-base">Current programme and batch</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 p-4 pt-0 sm:grid-cols-2">
        <p>
          <span className="text-muted-foreground">Programme</span>
          <br />
          {placement.programmeName}
        </p>
        <p>
          <span className="text-muted-foreground">Batch</span>
          <br />
          {placement.batchName}
        </p>
        <p>
          <span className="text-muted-foreground">Semester</span>
          <br />
          {placement.semesterName}
        </p>
        <p>
          <span className="text-muted-foreground">Section</span>
          <br />
          {placement.sectionName}
        </p>
        {placement.specializationName ? (
          <p className="sm:col-span-2">
            <span className="text-muted-foreground">Specialization</span>
            <br />
            {placement.specializationName}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
