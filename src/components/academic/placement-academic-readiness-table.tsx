"use client";

import { useMemo, useState } from "react";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import { StudentAcademicActionModal } from "@/components/academic/people-action-modals";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { compareIssmDataTableTextThenId } from "@/lib/datatable/initialize-datatable";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import type { PlacementAcademicReadinessRow } from "@/server/services/academic-mapping/placement-readiness";

export function PlacementAcademicReadinessTable({ rows }: { rows: PlacementAcademicReadinessRow[] }) {
  const [academicId, setAcademicId] = useState<string | null>(null);

  const sortedRows = useMemo(
    () =>
      [...rows].sort((left, right) =>
        compareIssmDataTableTextThenId(
          left.studentName,
          right.studentName,
          left.studentProfileId,
          right.studentProfileId,
        ),
      ),
    [rows],
  );

  const columns = useMemo<IssmDataTableColumn<PlacementAcademicReadinessRow>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.studentName} ${row.registerNumber}`,
      },
      { key: "programme", label: "Programme", getValue: (row) => row.programme },
      { key: "batch", label: "Batch", getValue: (row) => row.batch },
      { key: "semester", label: "Semester", getValue: (row) => row.semester },
      { key: "section", label: "Section", getValue: (row) => row.section },
      { key: "campus", label: "Campus", getValue: (row) => row.campusName },
      { key: "house", label: "House", getValue: (row) => row.house ?? "" },
      { key: "mentor", label: "Mentor", getValue: (row) => row.mentor ?? "" },
      {
        key: "specialization",
        label: "Specialization",
        getValue: (row) =>
          specializationAppliesForSemesterSequence(row.semesterSequence)
            ? row.specialization ?? ""
            : "Not required (Sem 1–2)",
      },
      { key: "academicStatus", label: "Academic Status", getValue: (row) => row.academicStatus },
      {
        key: "placementDataStatus",
        label: "Placement Data Status",
        getValue: (row) =>
          row.placementDataStatus === "Ready"
            ? "Ready"
            : `Incomplete ${row.missing.join(", ")}`,
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  return (
    <>
      <div className="issm-placements-directory">
        <IssmDataTable
          tableId="academic-placement-readiness"
          className="lead-desk-datatable"
          columnSort={false}
          rows={sortedRows}
          columns={columns}
          getRowKey={(row) => row.studentProfileId}
          searchPlaceholder="Search student, programme, campus…"
          emptyMessage="No active student enrolments match this search."
          tableClassName="min-w-[960px]"
          renderRow={(row) => (
            <>
              <td>
                <div className="font-medium">{row.studentName}</div>
                <div className="text-[12px] text-[var(--issm-muted)]">{row.registerNumber}</div>
              </td>
              <td>{row.programme}</td>
              <td>{row.batch}</td>
              <td>{row.semester}</td>
              <td>{row.section}</td>
              <td>{row.campusName}</td>
              <td>{row.house ?? "—"}</td>
              <td>{row.mentor ?? "—"}</td>
              <td>
                {specializationAppliesForSemesterSequence(row.semesterSequence)
                  ? row.specialization ?? "—"
                  : "Not required (Sem 1–2)"}
              </td>
              <td>{row.academicStatus}</td>
              <td>
                {row.placementDataStatus === "Ready" ? (
                  <span className="font-medium text-[var(--issm-ink)]">Ready</span>
                ) : (
                  <div>
                    <span className="font-medium text-destructive">Incomplete</span>
                    <div className="text-[12px] text-[var(--issm-muted)]">
                      Missing: {row.missing.join(", ")}
                    </div>
                  </div>
                )}
              </td>
              <td className="academic-col-actions">
                <AcademicIconAction
                  label={`View academic for ${row.studentName}`}
                  icon="academic"
                  data-action="ACADEMIC"
                  onClick={() => setAcademicId(row.studentProfileId)}
                />
              </td>
            </>
          )}
        />
      </div>
      {academicId ? (
        <StudentAcademicActionModal studentId={academicId} onClose={() => setAcademicId(null)} />
      ) : null}
    </>
  );
}
