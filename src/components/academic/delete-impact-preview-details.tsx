"use client";

import Link from "next/link";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import type { AcademicSetupDeleteImpact } from "@/server/services/academic-masters/write";

export function DeleteImpactPreviewDetails({
  impact,
}: {
  impact: AcademicSetupDeleteImpact;
}) {
  const details = impact.blockerDetails;
  const campusParam = impact.campusId ? `&campus=${encodeURIComponent(impact.campusId)}` : "";

  return (
    <div className="mt-3 max-h-[55vh] space-y-2.5 overflow-y-auto pr-1 text-[12px]">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
        <p className="font-semibold text-[var(--issm-ink)]">
          Will be hidden / archived in {impact.campusName} only:
        </p>
        <ul className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[var(--issm-muted)]">
          <li>
            Programmes: <strong className="text-[var(--issm-ink)]">{impact.willArchive.programmes}</strong>
          </li>
          <li>
            Batches: <strong className="text-[var(--issm-ink)]">{impact.willArchive.batches}</strong>
          </li>
          <li>
            Sections: <strong className="text-[var(--issm-ink)]">{impact.willArchive.sections}</strong>
          </li>
          <li>
            Semesters: <strong className="text-[var(--issm-ink)]">{impact.willArchive.semesters}</strong>
          </li>
          <li>
            Subjects: <strong className="text-[var(--issm-ink)]">{impact.willArchive.subjects}</strong>
          </li>
          <li>
            Specializations:{" "}
            <strong className="text-[var(--issm-ink)]">{impact.willArchive.specializations}</strong>
          </li>
          {impact.willArchive.academicYears > 0 ? (
            <li>
              Academic years:{" "}
              <strong className="text-[var(--issm-ink)]">{impact.willArchive.academicYears}</strong>
            </li>
          ) : null}
          {impact.willArchive.houses > 0 ? (
            <li>
              Houses: <strong className="text-[var(--issm-ink)]">{impact.willArchive.houses}</strong>
            </li>
          ) : null}
        </ul>
      </div>

      <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-2.5 text-emerald-950">
        <p className="font-semibold">Preserved historical records (never deleted):</p>
        <p className="mt-0.5">
          Historical attendance sessions preserved:{" "}
          <strong>{impact.preserved.attendanceSessions}</strong>. Historical attendance reports
          remain accessible to authorized staff, and no records in any other campus are modified.
          Ended assignments are never reactivated automatically if this setup is later restored.
        </p>
      </div>

      {!impact.canDelete ? (
        <div className="space-y-2 rounded-md border border-[var(--issm-danger)]/30 bg-[var(--issm-danger-soft)] p-2.5 text-[var(--issm-danger)]">
          <p className="font-semibold">
            Deletion cannot continue until these blocking dependencies in {impact.campusName} are
            resolved. Protected academic records cannot be removed from this dialog.
          </p>

          {impact.blockers.facultyAssignments > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Active faculty subject assignments ({impact.blockers.facultyAssignments})
                </p>
                <Link
                  href={`/academics/admin/academic?tab=faculty-assignments${campusParam}`}
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Assignments
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                End each active teaching assignment first (faculty profiles and login accounts stay
                active).
              </p>
              {details?.facultyAssignments?.length ? (
                <ul className="mt-1.5 max-h-[140px] space-y-1 overflow-y-auto text-[11px]">
                  {details.facultyAssignments.map((item) => (
                    <li
                      key={item.id}
                      className="rounded bg-[#f8fafc] px-2 py-1"
                    >
                      <span className="font-medium">{item.facultyName}</span>
                      {item.employeeId ? ` (${item.employeeId})` : ""}
                      {" — "}
                      {[
                        item.programmeName,
                        item.academicYearName,
                        item.semesterName,
                        item.sectionName,
                        item.subjectName,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      {item.effectiveFrom ? (
                        <span className="text-[var(--issm-muted)]">
                          {" "}
                          · from {formatDisplayDate(item.effectiveFrom)}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {impact.blockers.classTeacherAssignments > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Active class teacher assignments ({impact.blockers.classTeacherAssignments})
                </p>
                <Link
                  href={`/academics/admin/academic?tab=sections${campusParam}`}
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Assignments
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                Close the class teacher responsibility from the faculty member&apos;s Edit
                Assignments dialog or from Sections without deactivating the faculty profile.
              </p>
              {details?.classTeacherAssignments?.length ? (
                <ul className="mt-1.5 max-h-[120px] space-y-1 overflow-y-auto text-[11px]">
                  {details.classTeacherAssignments.map((item) => (
                    <li key={item.id} className="rounded bg-[#f8fafc] px-2 py-1">
                      <span className="font-medium">{item.facultyName}</span>
                      {item.employeeId ? ` (${item.employeeId})` : ""}
                      {" — "}
                      {[
                        item.programmeName,
                        item.academicYearName,
                        item.semesterName,
                        item.sectionName,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {impact.blockers.assessments > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Assessments ({impact.blockers.assessments}
                  {impact.blockers.assessmentMarks > 0
                    ? ` · ${impact.blockers.assessmentMarks} marks recorded`
                    : ""}
                  )
                </p>
                <Link
                  href="/academics/admin/assessments"
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Records
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                Assessments and recorded marks are protected academic records and block archival.
              </p>
              {details?.assessments?.length ? (
                <ul className="mt-1.5 max-h-[120px] space-y-1 overflow-y-auto text-[11px]">
                  {details.assessments.map((item) => (
                    <li key={item.id} className="rounded bg-[#f8fafc] px-2 py-1">
                      <span className="font-medium">{item.title}</span>
                      {" — "}
                      {[
                        item.programmeName,
                        item.semesterName,
                        item.sectionName,
                        item.subjectName,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      {typeof item.marksCount === "number" && item.marksCount > 0
                        ? ` (${item.marksCount} marks)`
                        : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {impact.blockers.timetableEntries > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Active timetable entries ({impact.blockers.timetableEntries})
                </p>
                <Link
                  href="/academics/admin/timetable"
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Records
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                Archive active scheduled timetable entries before archiving this setup record.
              </p>
              {details?.timetableEntries?.length ? (
                <ul className="mt-1.5 max-h-[120px] space-y-1 overflow-y-auto text-[11px]">
                  {details.timetableEntries.map((item) => (
                    <li key={item.id} className="rounded bg-[#f8fafc] px-2 py-1">
                      <span className="font-medium">{item.dayOrDate}</span>
                      {item.startTime && item.endTime
                        ? ` ${item.startTime.slice(0, 5)}–${item.endTime.slice(0, 5)}`
                        : ""}
                      {" — "}
                      {[item.subjectName, item.sectionName, item.facultyName]
                        .filter(Boolean)
                        .join(" · ")}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {impact.blockers.studentEnrolments > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Student enrolments ({impact.blockers.studentEnrolments})
                </p>
                <Link
                  href="/academics/admin/students"
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Records
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                Student enrolments are protected academic history and prevent archival.
              </p>
              {details?.studentEnrolments?.length ? (
                <ul className="mt-1.5 max-h-[120px] space-y-1 overflow-y-auto text-[11px]">
                  {details.studentEnrolments.map((item) => (
                    <li key={item.id} className="rounded bg-[#f8fafc] px-2 py-1">
                      <span className="font-medium">{item.studentName}</span>
                      {item.registerNumber ? ` (${item.registerNumber})` : ""}
                      {" — "}
                      {[item.programmeName, item.semesterName, item.sectionName]
                        .filter(Boolean)
                        .join(" · ")}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {impact.blockers.teachingMaterials > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Teaching materials ({impact.blockers.teachingMaterials})
                </p>
                <Link
                  href="/academics/admin/teaching-materials"
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Records
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                Teaching materials linked to this setup prevent archival.
              </p>
              {details?.teachingMaterials?.length ? (
                <ul className="mt-1.5 max-h-[100px] space-y-1 overflow-y-auto text-[11px]">
                  {details.teachingMaterials.map((item) => (
                    <li key={item.id} className="rounded bg-[#f8fafc] px-2 py-1">
                      <span className="font-medium">{item.title}</span>
                      {" — "}
                      {[item.programmeName, item.semesterName, item.subjectName]
                        .filter(Boolean)
                        .join(" · ")}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {impact.blockers.admissionHandovers > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Admissions handovers ({impact.blockers.admissionHandovers})
                </p>
                <Link
                  href="/academics/admin/students"
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Records
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                Admissions handover records reference this batch or section and cannot be removed.
              </p>
            </div>
          ) : null}

          {impact.blockers.houseMentors > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Active house mentors ({impact.blockers.houseMentors})
                </p>
                <Link
                  href={`/academics/admin/academic?tab=mentors${campusParam}`}
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Assignments
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                End the mentorship responsibility without deactivating the faculty profile.
              </p>
              {details?.houseMentors?.length ? (
                <ul className="mt-1.5 space-y-1 text-[11px]">
                  {details.houseMentors.map((item) => (
                    <li key={item.id} className="rounded bg-[#f8fafc] px-2 py-1">
                      <span className="font-medium">{item.facultyName}</span>
                      {item.employeeId ? ` (${item.employeeId})` : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {impact.blockers.houseStudents > 0 ? (
            <div className="rounded border border-[var(--issm-danger)]/20 bg-white p-2 text-[var(--issm-ink)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  Assigned house students ({impact.blockers.houseStudents})
                </p>
                <Link
                  href={`/academics/admin/academic?tab=houses${campusParam}`}
                  className="text-[11px] font-semibold text-[var(--issm-blue)] hover:underline"
                >
                  Review Records
                </Link>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                Reassign these students to another house before archiving.
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-[var(--issm-muted)]">
          No blocking enrolments, faculty assignments, class teacher assignments, assessments,
          marks, teaching materials, timetable entries, or admissions handovers were found in{" "}
          {impact.campusName}.
        </p>
      )}
    </div>
  );
}
