import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ScopeSummaryDto } from "@/types/dashboard";

export function ScopeSummary({ scopes }: { scopes: ScopeSummaryDto[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>My academic scope</CardTitle>
        <CardDescription>Only these areas contribute to dashboard counts.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {scopes.map((scope, index) => (
          <p key={`${scope.programmeName}-${index}`}>
            <span className="font-medium">{scope.programmeName}</span>
            {scope.batchName ? ` · ${scope.batchName}` : ""}
            {scope.semesterName ? ` · ${scope.semesterName}` : ""}
            {scope.sectionName ? ` · ${scope.sectionName}` : ""}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}
