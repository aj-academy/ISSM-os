"use client";

import { useTransition } from "react";
import Link from "next/link";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import {
  fileKindLabel,
  formatByteSize,
  formatStudentDate,
  groupAcademicHistoryBySemester,
} from "@/lib/academic/student-record-helpers";
import { cn } from "@/lib/utils";
import { getStudentDocumentSignedUrlAction } from "@/server/actions/student-workspace";
import {
  ACADEMIC_DOCUMENT_CATEGORY_LABELS,
  ACADEMIC_DOCUMENT_STATUS_LABELS,
} from "@/types/academic-documents";
import { STUDENT_STATUS_LABELS } from "@/types/people";
import type { StudentCompleteRecord } from "@/types/student-workspace";

export function StudentAcademicRecordView({
  record,
  inModal = false,
  onOpenProfile,
}: {
  record: StudentCompleteRecord;
  inModal?: boolean;
  onOpenProfile?: () => void;
}) {
  const toast = useAcademicToast();
  const [docPending, startDocTransition] = useTransition();
  const { student, currentEnrolment, enrolments, subjectsByEnrolmentId, attendance, assessments, documents } =
    record;

  const { groups, unmatchedAssessments } = groupAcademicHistoryBySemester({
    enrolments,
    subjectsByEnrolmentId,
    attendanceBySemester: attendance.bySemester,
    assessments,
  });

  function downloadDoc(documentId: string) {
    startDocTransition(async () => {
      const res = await getStudentDocumentSignedUrlAction(documentId);
      if (res.ok) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to open document."));
      }
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="p-4 pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-[18px]">
                  {inModal ? "Academic Summary" : `Academic Record — ${student.full_name}`}
                </CardTitle>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    student.status === "ACTIVE"
                      ? "bg-[var(--issm-success-soft)] text-[var(--issm-green)]"
                      : "bg-[#eef1f7] text-[var(--issm-muted)]",
                  )}
                >
                  {STUDENT_STATUS_LABELS[student.status] ?? student.status}
                </span>
              </div>
              <CardDescription className="text-[12px]">
                {student.register_number} · {record.institutionName} · {record.currentCampusLabel}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              {onOpenProfile ? (
                <Button type="button" size="compact" variant="outline" onClick={onOpenProfile}>
                  Student Profile
                </Button>
              ) : (
                <Button asChild size="compact" variant="outline">
                  <Link href={`/academics/admin/students/${student.id}`}>Student Profile</Link>
                </Button>
              )}
              {inModal ? (
                <Button asChild size="compact">
                  <Link href={`/academics/admin/students/${student.id}/academic`}>
                    Manage Enrolment &amp; Full Record
                  </Link>
                </Button>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 border-t border-[var(--issm-line)] p-4 pt-3 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
            <span className="text-[var(--issm-muted)]">Programme &amp; Batch</span>
            <p className="mt-0.5 font-semibold text-[var(--issm-ink)]">
              {currentEnrolment
                ? `${currentEnrolment.programmeCode} — ${currentEnrolment.batchName}`
                : "Not enrolled"}
            </p>
            <p className="text-[11px] text-[var(--issm-muted)]">
              {currentEnrolment?.academicYearLabel ?? "Academic year not linked"}
            </p>
          </div>
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
            <span className="text-[var(--issm-muted)]">Current Semester &amp; Section</span>
            <p className="mt-0.5 font-semibold text-[var(--issm-ink)]">
              {currentEnrolment
                ? `${currentEnrolment.semesterName} · ${currentEnrolment.sectionName}`
                : "—"}
            </p>
            <p className="text-[11px] text-[var(--issm-muted)]">
              {enrolments.length} semester enrolment{enrolments.length === 1 ? "" : "s"} recorded
            </p>
          </div>
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
            <span className="text-[var(--issm-muted)]">Overall Attendance</span>
            <p className="mt-0.5 font-semibold text-[var(--issm-ink)]">
              {attendance.overall.countedSessions > 0
                ? attendance.overall.displayPercentage
                : "Not recorded"}
            </p>
            <p className="text-[11px] text-[var(--issm-muted)]">
              {attendance.overall.countedSessions > 0
                ? `${attendance.overall.attendedCount} of ${attendance.overall.countedSessions} conducted periods`
                : "No conducted periods recorded"}
            </p>
          </div>
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
            <span className="text-[var(--issm-muted)]">Assessments &amp; Documents</span>
            <p className="mt-0.5 font-semibold text-[var(--issm-ink)]">
              {assessments.length} assessments · {documents.length} docs
            </p>
            <p className="text-[11px] text-[var(--issm-muted)]">
              Credits / SGPA / CGPA are not recorded in the academic schema
            </p>
          </div>
        </CardContent>
      </Card>

      {groups.length === 0 ? (
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-[15px]">No Academic Enrolment History Yet</CardTitle>
            <CardDescription className="text-[13px]">
              This student has not been assigned to a programme, batch, semester, and section yet.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 p-4 pt-2">
            <Button asChild size="compact">
              <Link href={`/academics/admin/students/${student.id}/academic`}>
                Assign Academic Enrolment
              </Link>
            </Button>
            <Button asChild size="compact" variant="outline">
              <Link href="/academics/admin/academic">Open Academic Setup</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => {
            const { enrolment, subjects, attendance: semAttendance, assessments: semAssessments } =
              group;
            const showSpec = specializationAppliesForSemesterSequence(enrolment.semesterSequence);
            return (
              <Card key={enrolment.id}>
                <CardHeader className="border-b border-[var(--issm-line)] p-4 pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-[15px]">
                        {enrolment.semesterName} — {enrolment.programmeCode}{" "}
                        {enrolment.programmeName}
                      </CardTitle>
                      <CardDescription className="text-[12px]">
                        Batch: {enrolment.batchName}
                        {enrolment.academicYearLabel ? ` · ${enrolment.academicYearLabel}` : ""} ·
                        Section: {enrolment.sectionName}
                        {enrolment.awardingUniversityName
                          ? ` · Awarding University: ${enrolment.awardingUniversityName}`
                          : ""}
                        {showSpec && enrolment.specializationName
                          ? ` · Specialization: ${enrolment.specializationName}`
                          : ""}
                        {" · "}
                        {formatStudentDate(enrolment.effectiveFrom)}
                        {enrolment.effectiveTo ? ` → ${formatStudentDate(enrolment.effectiveTo)}` : ""}
                      </CardDescription>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        enrolment.status === "ACTIVE"
                          ? "bg-[var(--issm-success-soft)] text-[var(--issm-green)]"
                          : "bg-[#eef1f7] text-[var(--issm-muted)]",
                      )}
                    >
                      {enrolment.status}
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 p-4 pt-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
                        Registered Subjects ({subjects.length})
                      </p>
                      {subjects.length === 0 ? (
                        <Link
                          href="/academics/admin/academic?tab=subjects"
                          className="text-[12px] font-semibold text-[var(--issm-blue)] hover:underline"
                        >
                          Configure Subjects
                        </Link>
                      ) : null}
                    </div>
                    {subjects.length === 0 ? (
                      <p className="text-[12px] text-[var(--issm-muted)]">
                        No active subjects mapped to {enrolment.programmeCode} ·{" "}
                        {enrolment.semesterName}.
                      </p>
                    ) : (
                      <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                        <table className="academic-table min-w-[500px]">
                          <thead>
                            <tr>
                              <th>Course Code</th>
                              <th>Course / Subject Name</th>
                              <th>Assigned Faculty</th>
                            </tr>
                          </thead>
                          <tbody>
                            {subjects.map((subj) => (
                              <tr key={subj.id}>
                                <td className="font-medium">{subj.code}</td>
                                <td>{subj.name}</td>
                                <td>
                                  {subj.facultyName
                                    ? subj.facultyEmployeeId
                                      ? `${subj.facultyName} (${subj.facultyEmployeeId})`
                                      : subj.facultyName
                                    : "Not assigned"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-[var(--issm-line)] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
                        Semester Attendance
                      </p>
                      <Link
                        href="/academics/admin/attendance"
                        className="text-[12px] font-semibold text-[var(--issm-blue)] hover:underline"
                      >
                        Open Attendance
                      </Link>
                    </div>
                    {semAttendance ? (
                      <div className="grid gap-2 rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5 text-[12px] sm:grid-cols-5">
                        <div>
                          <span className="text-[var(--issm-muted)]">Attendance %</span>
                          <p className="font-semibold text-[var(--issm-ink)]">
                            {semAttendance.displayPercentage}
                          </p>
                        </div>
                        <div>
                          <span className="text-[var(--issm-muted)]">Conducted</span>
                          <p className="font-semibold text-[var(--issm-ink)]">
                            {semAttendance.conductedPeriods}
                          </p>
                        </div>
                        <div>
                          <span className="text-[var(--issm-muted)]">Present</span>
                          <p className="font-semibold text-[var(--issm-ink)]">
                            {semAttendance.presentCount}
                          </p>
                        </div>
                        <div>
                          <span className="text-[var(--issm-muted)]">OD</span>
                          <p className="font-semibold text-[var(--issm-ink)]">
                            {semAttendance.odCount}
                          </p>
                        </div>
                        <div>
                          <span className="text-[var(--issm-muted)]">Absent</span>
                          <p className="font-semibold text-[var(--issm-ink)]">
                            {semAttendance.absentCount}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[12px] text-[var(--issm-muted)]">
                        No conducted attendance sessions recorded for {enrolment.semesterName} yet.
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-[var(--issm-line)] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
                        Assessments &amp; Examination Results ({semAssessments.length})
                      </p>
                      <div className="flex gap-3">
                        <Link
                          href="/academics/admin/assessments"
                          className="text-[12px] font-semibold text-[var(--issm-blue)] hover:underline"
                        >
                          Assessments
                        </Link>
                        <Link
                          href="/academics/admin/marks"
                          className="text-[12px] font-semibold text-[var(--issm-blue)] hover:underline"
                        >
                          Enter / Review Marks
                        </Link>
                      </div>
                    </div>
                    {semAssessments.length === 0 ? (
                      <p className="text-[12px] text-[var(--issm-muted)]">
                        No assessments or examination results recorded for {enrolment.semesterName}{" "}
                        yet.
                      </p>
                    ) : (
                      <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                        <table className="academic-table min-w-[680px]">
                          <thead>
                            <tr>
                              <th>Assessment</th>
                              <th>Subject</th>
                              <th>Date</th>
                              <th>Status</th>
                              <th>Marks</th>
                              <th>Published</th>
                            </tr>
                          </thead>
                          <tbody>
                            {semAssessments.map((item) => (
                              <tr key={item.assessmentId}>
                                <td>
                                  <p className="font-medium text-[var(--issm-ink)]">{item.title}</p>
                                  <p className="text-[11px] text-[var(--issm-muted)]">
                                    {item.assessmentType}
                                  </p>
                                </td>
                                <td>
                                  {item.subjectCode ? `${item.subjectCode} — ` : ""}
                                  {item.subjectName}
                                </td>
                                <td className="whitespace-nowrap">
                                  {formatStudentDate(item.startsAt)}
                                </td>
                                <td>{item.entryStatus ?? item.assessmentStatus}</td>
                                <td className="font-semibold">
                                  {item.marksObtained != null
                                    ? `${item.marksObtained} / ${item.maximumMarks}`
                                    : `— / ${item.maximumMarks}`}
                                </td>
                                <td>
                                  {item.resultsPublishedAt
                                    ? formatStudentDate(item.resultsPublishedAt)
                                    : "Not published"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {unmatchedAssessments.length > 0 ? (
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-[15px]">Additional Recorded Assessments</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-2">
            <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
              <table className="academic-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Assessment</th>
                    <th>Semester</th>
                    <th>Subject</th>
                    <th>Status</th>
                    <th>Marks</th>
                  </tr>
                </thead>
                <tbody>
                  {unmatchedAssessments.map((item) => (
                    <tr key={item.assessmentId}>
                      <td className="font-medium">{item.title}</td>
                      <td>{item.semesterName}</td>
                      <td>{item.subjectName}</td>
                      <td>{item.entryStatus ?? item.assessmentStatus}</td>
                      <td>
                        {item.marksObtained != null
                          ? `${item.marksObtained} / ${item.maximumMarks}`
                          : `— / ${item.maximumMarks}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="p-4 pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-[15px]">Academic Documents ({documents.length})</CardTitle>
            <Link
              href={`/academics/admin/documents?owner=STUDENT:${student.id}`}
              className="text-[12px] font-semibold text-[var(--issm-blue)] hover:underline"
            >
              Open in Documents
            </Link>
          </div>
        </CardHeader>
        <CardContent className="p-4 pt-2">
          {documents.length === 0 ? (
            <p className="text-[12px] text-[var(--issm-muted)]">
              No academic documents uploaded for this student yet.
            </p>
          ) : (
            <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
              <table className="academic-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Category</th>
                    <th>File</th>
                    <th>Uploaded</th>
                    <th>Status</th>
                    <th className="academic-col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((doc) => (
                    <tr key={doc.id}>
                      <td className="font-medium">{doc.title}</td>
                      <td>{ACADEMIC_DOCUMENT_CATEGORY_LABELS[doc.category] ?? doc.category}</td>
                      <td>
                        {doc.fileName} ({fileKindLabel(doc.mimeType, doc.fileName)} ·{" "}
                        {formatByteSize(doc.byteSize)})
                      </td>
                      <td className="whitespace-nowrap">{formatStudentDate(doc.createdAt)}</td>
                      <td>{ACADEMIC_DOCUMENT_STATUS_LABELS[doc.status]}</td>
                      <td className="academic-col-actions">
                        <AcademicIconActions>
                          <AcademicIconAction
                            label={`View ${doc.title}`}
                            icon="view"
                            data-action="VIEW"
                            data-record-id={doc.id}
                            disabled={docPending}
                            onClick={() => downloadDoc(doc.id)}
                          />
                          <AcademicIconAction
                            label={`Download ${doc.title}`}
                            icon="download"
                            data-action="DOWNLOAD"
                            data-record-id={doc.id}
                            disabled={docPending}
                            onClick={() => downloadDoc(doc.id)}
                          />
                        </AcademicIconActions>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
