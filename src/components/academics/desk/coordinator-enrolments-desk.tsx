"use client";

import { useMemo } from "react";
import {
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import { ACADEMICS_DESK_PAGE_SIZES } from "@/lib/academics/desk-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";

type EnrolmentRow = {
  id: string;
  studentProfileId: string;
  registerNumber: string;
  fullName: string;
  placement: string;
};

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name);
  }
  return "—";
}

export function CoordinatorEnrolmentsDesk({
  rows,
}: {
  rows: Record<string, unknown>[];
}) {
  const mapped = useMemo<EnrolmentRow[]>(
    () =>
      rows.map((row) => {
        const student = row.student_profiles as
          | { register_number?: string; full_name?: string }
          | null;
        return {
          id: String(row.id),
          studentProfileId: String(row.student_profile_id ?? ""),
          registerNumber: String(student?.register_number ?? ""),
          fullName: String(student?.full_name ?? ""),
          placement: `${nameOf(row.programmes)} / ${nameOf(row.batches)} / ${nameOf(row.semesters)} / ${nameOf(row.sections)}`,
        };
      }),
    [rows],
  );

  const columns = useMemo<IssmDataTableColumn<EnrolmentRow>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.registerNumber} ${row.fullName}`,
      },
      {
        key: "placement",
        label: "Programme / Batch / Semester / Section",
        getValue: (row) => row.placement,
      },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
        className: "academic-col-actions",
      },
    ],
    [],
  );

  return (
    <AdmissionsSectionCard title="Enrolments">
      <div className="space-y-3">
        <AcademicsDeskKpiChips
          items={[{ key: "TOTAL", label: "Total Students", value: mapped.length, active: true }]}
          ariaLabel="Enrolment counts"
        />
        <div className="lead-desk-datatable">
          <IssmDataTable
            tableId="coordinator-enrolments-desk"
            className="lead-desk-datatable"
            mode="client"
            columnSort={false}
            rows={mapped}
            columns={columns}
            getRowKey={(row) => row.id}
            searchPlaceholder="Search register number or name"
            pageSizeOptions={ACADEMICS_DESK_PAGE_SIZES}
            defaultPageSize={50}
            emptyMessage="No enrolments are visible in your scope."
            noMatchMessage="No enrolments match this search."
            renderRow={(row) => (
              <>
                <td>
                  <div className="font-semibold text-[var(--issm-ink)]">
                    {row.fullName || "—"}
                  </div>
                  <div className="text-[11px] text-[var(--issm-muted)]">
                    {row.registerNumber || "—"}
                  </div>
                </td>
                <td className="max-w-[420px] truncate text-[var(--issm-muted)]">{row.placement}</td>
                <td className="academic-col-actions">
                  <AcademicIconActions>
                    <AcademicIconLink
                      label={`View academic record for ${row.fullName || "student"}`}
                      icon="academic"
                      href={`/academics/coordinator/students/${row.studentProfileId}`}
                      data-action="VIEW"
                      data-record-id={row.studentProfileId}
                    />
                  </AcademicIconActions>
                </td>
              </>
            )}
          />
        </div>
      </div>
    </AdmissionsSectionCard>
  );
}
