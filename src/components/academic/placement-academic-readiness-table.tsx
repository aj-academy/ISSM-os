"use client";

import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import { StudentAcademicActionModal } from "@/components/academic/people-action-modals";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import type { PlacementAcademicReadinessRow } from "@/server/services/academic-mapping/placement-readiness";
import { useState } from "react";

export function PlacementAcademicReadinessTable({ rows }: { rows: PlacementAcademicReadinessRow[] }) {
  const [academicId, setAcademicId] = useState<string | null>(null);

  return (
    <>
      <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
        <table className="academic-table min-w-[960px]">
          <thead>
            <tr>
              <th>Student</th>
              <th>Programme</th>
              <th>Batch</th>
              <th>Semester</th>
              <th>Section</th>
              <th>Campus</th>
              <th>House</th>
              <th>Mentor</th>
              <th>Specialization</th>
              <th>Academic Status</th>
              <th>Placement Data Status</th>
              <th className="academic-col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.studentProfileId}>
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
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {academicId ? (
        <StudentAcademicActionModal studentId={academicId} onClose={() => setAcademicId(null)} />
      ) : null}
    </>
  );
}
