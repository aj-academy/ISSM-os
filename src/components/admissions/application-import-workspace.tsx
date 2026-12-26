"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsProgressLoader,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import {
  importApplicationsAction,
  type ApplicationCsvImportRowResult,
} from "@/server/actions/admissions-application-intake";

type ParsedUpload =
  | { format: "CSV"; csvText: string }
  | { format: "XLSX"; matrix: string[][] };

/** Reads a CSV as text, or the first sheet of an XLSX/XLS workbook as a string matrix. */
async function readApplicationImportFile(file: File): Promise<ParsedUpload> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    const XLSX = await import("xlsx");
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheetName = workbook.SheetNames[0];
    const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
    if (!sheet) throw new Error("The workbook has no sheets.");
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: "",
      blankrows: true,
    });
    return {
      format: "XLSX",
      matrix: matrix.map((row) => row.map((cell) => String(cell ?? "").trim())),
    };
  }
  if (lower.endsWith(".csv") || file.type === "text/csv") {
    return { format: "CSV", csvText: await file.text() };
  }
  throw new Error("Unsupported file type. Upload a .csv or .xlsx file.");
}

function importStatusLabel(status: ApplicationCsvImportRowResult["status"]) {
  switch (status) {
    case "READY":
      return "Ready";
    case "EXISTING_APPLICATION":
      return "Existing application";
    case "NEEDS_REVIEW":
      return "Needs review";
    case "INVALID":
      return "Invalid";
    default:
      return status;
  }
}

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
        description="Upload a CSV or Excel file of applications."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/applications/intake-inbox">Intake inbox</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/applications">Back to Applications</Link>
            </Button>
          </div>
        }
      />

      <AdmissionsSectionCard
        title="Upload CSV or XLSX"
        description="Upload a CSV or Excel file. Include name, mobile, and programme offering or programme code. Email is optional."
      >
        {!canManage ? (
          <p className="text-sm text-[var(--issm-muted)]">
            You do not have permission to import applications.
          </p>
        ) : (
          <form data-issm-confirm="save"
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const file = (new FormData(form).get("file") as File | null) ?? null;
              if (!file || file.size === 0) {
                setError("Choose a CSV or XLSX file.");
                return;
              }
              startTransition(async () => {
                setError(null);
                setMessage(null);
                try {
                  const parsed = await readApplicationImportFile(file);
                  const payload = new FormData();
                  payload.set("fileName", file.name);
                  payload.set("fileFormat", parsed.format);
                  payload.set("submit", "true");
                  if (parsed.format === "CSV") payload.set("csvText", parsed.csvText);
                  else payload.set("rowsJson", JSON.stringify(parsed.matrix));
                  const result = await importApplicationsAction(payload);
                  setMessage(result.message);
                  setError(result.ok ? null : result.message);
                  setRows(result.rows);
                } catch {
                  setRows([]);
                  setMessage(null);
                  setError("The file could not be read. Check the format and try again.");
                }
              });
            }}
          >
            <AdmissionsField
              id="application-import-file"
              label="CSV or XLSX file"
              required
              error={error ?? undefined}
              help="Name-only files split the first word as first name and the rest as last name. Rows without email are marked Needs review when the offering is matched."
            >
              <input
                id="application-import-file"
                type="file"
                name="file"
                accept=".csv,text/csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                required
                className="block w-full text-sm"
              />
            </AdmissionsField>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Importing…" : "Validate & import"}
            </Button>
            {pending ? (
              <AdmissionsProgressLoader
                label="Importing applications…"
                detail="Validating rows and creating applications."
                className="py-4"
              />
            ) : null}
          </form>
        )}
        {message && !error ? <p className="mt-3 text-sm text-emerald-800">{message}</p> : null}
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
                  <td className="font-semibold">{importStatusLabel(row.status)}</td>
                  <td className="text-[11px] text-[var(--issm-muted)]">{row.reason ?? "—"}</td>
                  <td className="font-mono text-[11px]">
                    {row.applicationNumber ?? "—"}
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
