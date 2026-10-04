"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import {
  importApplicationsCsvAction,
  type ApplicationCsvImportRowResult,
} from "@/server/actions/admissions-application-intake";

export function AdmissionsApplicationImportWorkspace({
  canManage,
}: {
  canManage: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [rows, setRows] = useState<ApplicationCsvImportRowResult[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Import applications"
        description="CSV rows pass through the canonical application intake service (BULK_IMPORT). XLSX is not yet supported."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/applications">Back to Applications</Link>
          </Button>
        }
      />

      <AdmissionsSectionCard
        title="Upload CSV"
        description="Required headers: first_name, last_name, mobile, offering_id. Optional: email. XLSX / XLS — NOT YET SUPPORTED."
      >
        {!canManage ? (
          <p className="text-sm text-[var(--issm-muted)]">
            You do not have permission to import applications.
          </p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              startTransition(async () => {
                const result = await importApplicationsCsvAction(formData);
                setMessage(result.message);
                setError(result.ok ? null : result.message);
                setRows(result.rows);
              });
            }}
          >
            <input
              type="file"
              name="file"
              accept=".csv,text/csv"
              required
              className="block w-full text-sm"
            />
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Importing…" : "Validate & import"}
            </Button>
          </form>
        )}
        {message ? <p className="mt-3 text-sm text-emerald-800">{message}</p> : null}
        {error ? (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
      </AdmissionsSectionCard>

      {rows.length > 0 ? (
        <AdmissionsSectionCard title="Import results">
          <AdmissionsDataTable stickyHeader>
            <thead>
              <tr>
                <th>Row</th>
                <th>Status</th>
                <th>Reason</th>
                <th>Application</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.rowNumber}>
                  <td>{row.rowNumber}</td>
                  <td className="font-semibold">{row.status}</td>
                  <td className="text-[11px] text-[var(--issm-muted)]">{row.reason ?? "—"}</td>
                  <td className="font-mono text-[11px]">
                    {row.applicationNumber ?? row.applicationId ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}
