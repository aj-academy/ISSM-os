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
        <CardHeader>
          <CardTitle>{emptyTitle}</CardTitle>
          <CardDescription>{emptyDescription}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Current academic placement</CardTitle>
        <CardDescription>Taken from your ACTIVE enrolment only.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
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
