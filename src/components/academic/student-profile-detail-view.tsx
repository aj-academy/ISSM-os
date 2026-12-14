"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicStudentEmailButton } from "@/components/academic/academic-student-email-button";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { StudentEditDialog } from "@/components/academic/student-edit-workspace";
import {
  TransferCampusLauncher,
  type TransferCampusTarget,
} from "@/components/academic/transfer-campus-modal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import {
  activeDocumentsCount,
  fileKindLabel,
  formatByteSize,
  formatStudentDate,
  formatStudentDateTime,
} from "@/lib/academic/student-record-helpers";
import { cn } from "@/lib/utils";
import {
  getStudentComplianceSubmissionSignedUrlAction,
  getStudentDocumentSignedUrlAction,
} from "@/server/actions/student-workspace";
import {
  ACADEMIC_DOCUMENT_CATEGORY_LABELS,
  ACADEMIC_DOCUMENT_STATUS_LABELS,
} from "@/types/academic-documents";
import { ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS } from "@/types/academic-document-compliance";
import { STUDENT_STATUS_LABELS } from "@/types/people";
import type { StudentCompleteRecord } from "@/types/student-workspace";

export type StudentProfileSection =
  | "overview"
  | "academic"
  | "attendance"
  | "assessments"
  | "documents"
  | "admissions"
  | "activity"
  | "placements";

const SECTIONS: Array<{ id: StudentProfileSection; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "academic", label: "Academic Details" },
  { id: "attendance", label: "Attendance" },
  { id: "assessments", label: "Assessments & Results" },
  { id: "documents", label: "Documents" },
  { id: "admissions", label: "Admissions" },
  { id: "activity", label: "Activity" },
  { id: "placements", label: "Placements" },
];

export function StudentProfileDetailView({
  record,
  transferTargets = [],
  inModal = false,
  emailActionSlot,
  sectionPending = null,
  onSectionChange,
  onOpenAcademicRecord,
  onRefresh,
}: {
  record: StudentCompleteRecord;
  transferTargets?: TransferCampusTarget[];
  inModal?: boolean;
  emailActionSlot?: ReactNode;
  sectionPending?: string | null;
  onSectionChange?: (section: StudentProfileSection) => void;
  onOpenAcademicRecord?: () => void;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [activeSection, setActiveSection] = useState<StudentProfileSection>("overview");
  const [editOpen, setEditOpen] = useState(false);
  const [editInitialTab, setEditInitialTab] = useState<"basic" | "academic" | "documents">("basic");
  const [docPending, startDocTransition] = useTransition();

  function selectSection(section: StudentProfileSection) {
    setActiveSection(section);
    onSectionChange?.(section);
  }

  const {
    student,
    currentEnrolment,
    enrolments,
    subjectsByEnrolmentId,
    attendance,
    assessments,
    documents,
    complianceSubmissions,
    admissionsConnection,
    transferHistory,
    activity,
    placements,
    mayTransfer,
  } = record;

  const activeDocTotal = activeDocumentsCount(documents);
  const currentSubjects = currentEnrolment
    ? (subjectsByEnrolmentId[currentEnrolment.id] ?? [])
    : [];
  const publishedMarksCount = assessments.filter((a) => Boolean(a.resultsPublishedAt)).length;

  function openDocumentSignedUrl(documentId: string) {
    startDocTransition(async () => {
      const res = await getStudentDocumentSignedUrlAction(documentId);
      if (res.ok) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to open document."));
      }
    });
  }

  function openComplianceSignedUrl(submissionId: string) {
    startDocTransition(async () => {
      const res = await getStudentComplianceSubmissionSignedUrlAction(submissionId);
      if (res.ok) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to open compliance file."));
      }
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="p-4 pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-[18px]">{student.full_name}</CardTitle>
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
                {student.register_number} · {student.official_email} · {record.currentCampusLabel}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="compact"
                onClick={() => {
                  setEditInitialTab("basic");
                  setEditOpen(true);
                }}
              >
                Edit Student
              </Button>
              {onOpenAcademicRecord ? (
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  onClick={onOpenAcademicRecord}
                >
                  Academic Record
                </Button>
              ) : (
                <Button asChild size="compact" variant="outline">
                  <Link href={`/academics/admin/students/${student.id}/academic`}>
                    Academic Record
                  </Link>
                </Button>
              )}
              {inModal ? (
                <Button asChild size="compact" variant="outline">
                  <Link href={`/academics/admin/students/${student.id}`}>Open Full Page</Link>
                </Button>
              ) : null}
              {emailActionSlot !== undefined ? (
                emailActionSlot
              ) : student.user_id ? (
                <AcademicStudentEmailButton
                  studentUserId={student.user_id}
                  studentName={student.full_name}
                  suggestedTo={student.official_email}
                />
              ) : null}
              {mayTransfer && transferTargets.length > 0 ? (
                <TransferCampusLauncher
                  studentProfileId={student.id}
                  studentName={student.full_name}
                  currentCampusLabel={record.currentCampusLabel}
                  targets={transferTargets}
                />
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 border-t border-[var(--issm-line)] p-4 pt-3 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
            <span className="text-[var(--issm-muted)]">Current Programme &amp; Semester</span>
            <p className="mt-0.5 font-semibold text-[var(--issm-ink)]">
              {currentEnrolment
                ? `${currentEnrolment.programmeCode} · ${currentEnrolment.semesterName}`
                : "Not assigned"}
            </p>
            <p className="text-[11px] text-[var(--issm-muted)]">
              {currentEnrolment
                ? `${currentEnrolment.batchName} · Section ${currentEnrolment.sectionName}`
                : "Assign placement in Edit Student"}
            </p>
          </div>
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
            <span className="text-[var(--issm-muted)]">Academic Attendance</span>
            <p className="mt-0.5 font-semibold text-[var(--issm-ink)]">
              {attendance.overall.countedSessions > 0
                ? attendance.overall.displayPercentage
                : "Not recorded"}
            </p>
            <p className="text-[11px] text-[var(--issm-muted)]">
              {attendance.overall.countedSessions > 0
                ? `${attendance.overall.attendedCount}/${attendance.overall.countedSessions} conducted periods`
                : "No conducted period attendance yet"}
            </p>
          </div>
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
            <span className="text-[var(--issm-muted)]">Assessments &amp; Results</span>
            <p className="mt-0.5 font-semibold text-[var(--issm-ink)]">
              {assessments.length} recorded · {publishedMarksCount} published
            </p>
            <p className="text-[11px] text-[var(--issm-muted)]">
              {assessments.length > 0
                ? "From official academic assessments"
                : "No assessment records yet"}
            </p>
          </div>
          <div className="rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-2.5">
            <span className="text-[var(--issm-muted)]">Documents</span>
            <p className="mt-0.5 font-semibold text-[var(--issm-ink)]">
              {activeDocTotal} active · {complianceSubmissions.length} compliance
            </p>
            <p className="text-[11px] text-[var(--issm-muted)]">
              Private bucket · signed URLs
            </p>
          </div>
        </CardContent>
      </Card>

      <div
        role="tablist"
        aria-label="Student profile sections"
        className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-2"
      >
        {SECTIONS.map((sec) => {
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectSection(sec.id)}
              className={cn(
                "cursor-pointer rounded-md border px-2.5 py-1.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-navy)]"
                  : "border-[var(--issm-line)] bg-white text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
              )}
            >
              {sec.label}
            </button>
          );
        })}
      </div>
      {sectionPending ? (
        <p className="m-0 text-[12px] text-[var(--issm-muted)]" aria-live="polite">
          Loading {sectionPending}…
        </p>
      ) : null}

      {activeSection === "overview" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-[15px]">Identity &amp; Contact</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 p-4 pt-2 text-[13px] sm:grid-cols-2">
              <InfoField label="Register number" value={student.register_number} />
              <InfoField label="Full name" value={student.full_name} />
              <InfoField label="Official email" value={student.official_email} />
              <InfoField label="Mobile" value={student.mobile ?? "—"} />
              <InfoField
                label="Student status"
                value={STUDENT_STATUS_LABELS[student.status] ?? student.status}
              />
              <InfoField label="Account status" value={record.accountStatus ?? "Not provisioned"} />
              <InfoField label="Institution" value={record.institutionName} />
              <InfoField label="Current campus" value={record.currentCampusLabel} />
              <InfoField label="Created" value={formatStudentDateTime(student.created_at)} />
              <InfoField label="Last updated" value={formatStudentDateTime(student.updated_at)} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-[15px]">Current Academic Standing</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 p-4 pt-2 text-[13px]">
              {currentEnrolment ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <InfoField
                    label="Programme"
                    value={`${currentEnrolment.programmeCode} — ${currentEnrolment.programmeName}`}
                  />
                  <InfoField label="Batch" value={currentEnrolment.batchName} />
                  <InfoField
                    label="Academic year"
                    value={currentEnrolment.academicYearLabel ?? "—"}
                  />
                  <InfoField label="Semester" value={currentEnrolment.semesterName} />
                  <InfoField label="Section" value={currentEnrolment.sectionName} />
                  {specializationAppliesForSemesterSequence(currentEnrolment.semesterSequence) ? (
                    <InfoField
                      label="Specialization"
                      value={currentEnrolment.specializationName ?? "Not assigned"}
                    />
                  ) : null}
                  {currentEnrolment.awardingUniversityName ? (
                    <InfoField
                      label="Awarding university"
                      value={currentEnrolment.awardingUniversityName}
                    />
                  ) : null}
                  <InfoField
                    label="Effective from"
                    value={formatStudentDate(currentEnrolment.effectiveFrom)}
                  />
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-[var(--issm-line)] p-3 text-[var(--issm-muted)]">
                  No active academic enrolment recorded yet.
                </div>
              )}
              <div className="border-t border-[var(--issm-line)] pt-2 text-[12px] text-[var(--issm-muted)]">
                Total enrolments in history: <strong>{enrolments.length}</strong> · Assigned
                subjects in current placement: <strong>{currentSubjects.length}</strong>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeSection === "academic" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="p-4 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-[15px]">Assigned Courses &amp; Subjects</CardTitle>
                <Button
                  type="button"
                  size="row"
                  variant="outline"
                  onClick={() => {
                    setEditInitialTab("academic");
                    setEditOpen(true);
                  }}
                >
                  Manage Placement
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              {!currentEnrolment ? (
                <p className="text-[13px] text-[var(--issm-muted)]">
                  Assign an active academic placement to see semester subjects.
                </p>
              ) : currentSubjects.length === 0 ? (
                <p className="text-[13px] text-[var(--issm-muted)]">
                  No active subjects are configured for {currentEnrolment.programmeName} ·{" "}
                  {currentEnrolment.semesterName}.
                </p>
              ) : (
                <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                  <table className="academic-table min-w-[540px]">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Subject Name</th>
                        <th>Assigned Faculty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {currentSubjects.map((subj) => (
                        <tr key={subj.id}>
                          <td className="font-medium">{subj.code}</td>
                          <td>{subj.name}</td>
                          <td>
                            {subj.facultyName
                              ? subj.facultyEmployeeId
                                ? `${subj.facultyName} (${subj.facultyEmployeeId})`
                                : subj.facultyName
                              : "Not assigned yet"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-[15px]">Enrolment History</CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              {enrolments.length === 0 ? (
                <p className="text-[13px] text-[var(--issm-muted)]">
                  No academic enrolment records found.
                </p>
              ) : (
                <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                  <table className="academic-table min-w-[760px]">
                    <thead>
                      <tr>
                        <th>Programme</th>
                        <th>Batch</th>
                        <th>Academic Year</th>
                        <th>Semester</th>
                        <th>Section</th>
                        <th>Specialization</th>
                        <th>Dates</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enrolments.map((row) => (
                        <tr key={row.id}>
                          <td>
                            {row.programmeCode} — {row.programmeName}
                          </td>
                          <td>{row.batchName}</td>
                          <td>{row.academicYearLabel ?? "—"}</td>
                          <td>{row.semesterName}</td>
                          <td>{row.sectionName}</td>
                          <td>
                            {specializationAppliesForSemesterSequence(row.semesterSequence)
                              ? (row.specializationName ?? "—")
                              : "Not required"}
                          </td>
                          <td className="whitespace-nowrap">
                            {formatStudentDate(row.effectiveFrom)}
                            {row.effectiveTo ? ` → ${formatStudentDate(row.effectiveTo)}` : ""}
                          </td>
                          <td>{row.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {transferHistory.length > 0 ? (
            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-[15px]">Campus Transfer History</CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-2">
                <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                  <table className="academic-table min-w-[680px]">
                    <thead>
                      <tr>
                        <th>From</th>
                        <th>To</th>
                        <th>Effective</th>
                        <th>Reason</th>
                        <th>Status</th>
                        <th>Initiated By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {transferHistory.map((row) => (
                        <tr key={row.id}>
                          <td>{row.fromCampusName}</td>
                          <td>{row.toCampusName}</td>
                          <td>{row.effectiveOn}</td>
                          <td>{row.reason || "—"}</td>
                          <td>{row.status}</td>
                          <td>{row.initiatedByName || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {activeSection === "attendance" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="p-4 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-[15px]">Attendance Summary</CardTitle>
                  <CardDescription className="text-[12px]">
                    Calculated from conducted period-wise academic sessions only (threshold{" "}
                    {attendance.overall.thresholdPercent}%).
                  </CardDescription>
                </div>
                <Button asChild size="row" variant="outline">
                  <Link href="/academics/admin/attendance">Open Attendance Module</Link>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              {attendance.overall.countedSessions === 0 ? (
                <p className="text-[13px] text-[var(--issm-muted)]">
                  No attendance records recorded yet.
                </p>
              ) : (
                <div className="grid gap-3 text-[13px] sm:grid-cols-5">
                  <InfoField
                    label="Overall %"
                    value={attendance.overall.displayPercentage ?? "—"}
                  />
                  <InfoField label="Conducted" value={String(attendance.overall.countedSessions)} />
                  <InfoField label="Present" value={String(attendance.overall.presentCount)} />
                  <InfoField label="On Duty (OD)" value={String(attendance.overall.odCount)} />
                  <InfoField label="Absent" value={String(attendance.overall.absentCount)} />
                </div>
              )}
            </CardContent>
          </Card>

          {attendance.bySubject.length > 0 ? (
            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-[15px]">Subject-wise Attendance</CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-2">
                <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                  <table className="academic-table min-w-[620px]">
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th>Conducted</th>
                        <th>Present</th>
                        <th>OD</th>
                        <th>Absent</th>
                        <th>Attendance %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attendance.bySubject.map((row) => (
                        <tr key={row.subjectId}>
                          <td>
                            {row.subjectCode ? `${row.subjectCode} — ` : ""}
                            {row.subjectName}
                          </td>
                          <td>{row.conductedPeriods}</td>
                          <td>{row.presentCount}</td>
                          <td>{row.odCount}</td>
                          <td>{row.absentCount}</td>
                          <td className="font-semibold">{row.displayPercentage}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {attendance.bySemester.length > 0 ? (
            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-[15px]">Semester-wise Attendance</CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-2">
                <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                  <table className="academic-table min-w-[560px]">
                    <thead>
                      <tr>
                        <th>Semester</th>
                        <th>Conducted</th>
                        <th>Present</th>
                        <th>OD</th>
                        <th>Absent</th>
                        <th>Attendance %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attendance.bySemester.map((row) => (
                        <tr key={row.semesterId}>
                          <td>{row.semesterName}</td>
                          <td>{row.conductedPeriods}</td>
                          <td>{row.presentCount}</td>
                          <td>{row.odCount}</td>
                          <td>{row.absentCount}</td>
                          <td className="font-semibold">{row.displayPercentage}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {activeSection === "assessments" ? (
        <Card>
          <CardHeader className="p-4 pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-[15px]">Assessments &amp; Results</CardTitle>
              <Button asChild size="row" variant="outline">
                <Link href="/academics/admin/marks">Open Marks &amp; Results</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-4 pt-2">
            {assessments.length === 0 ? (
              <p className="text-[13px] text-[var(--issm-muted)]">
                No academic results recorded yet.
              </p>
            ) : (
              <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                <table className="academic-table min-w-[760px]">
                  <thead>
                    <tr>
                      <th>Assessment</th>
                      <th>Subject</th>
                      <th>Semester</th>
                      <th>Date</th>
                      <th>Entry Status</th>
                      <th>Marks</th>
                      <th>Result Visibility</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assessments.map((row) => (
                      <tr key={row.assessmentId}>
                        <td>
                          <p className="font-medium text-[var(--issm-ink)]">{row.title}</p>
                          <p className="text-[11px] text-[var(--issm-muted)]">
                            {row.assessmentType}
                          </p>
                        </td>
                        <td>
                          {row.subjectCode ? `${row.subjectCode} — ` : ""}
                          {row.subjectName}
                        </td>
                        <td>{row.semesterName}</td>
                        <td className="whitespace-nowrap">{formatStudentDate(row.startsAt)}</td>
                        <td>{row.entryStatus ?? row.assessmentStatus}</td>
                        <td className="font-semibold">
                          {row.marksObtained != null
                            ? `${row.marksObtained} / ${row.maximumMarks}`
                            : `— / ${row.maximumMarks}`}
                        </td>
                        <td>{row.resultsPublishedAt ? "Published" : row.marksStatus ?? "Pending"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {activeSection === "documents" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="p-4 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-[15px]">Academic Documents ({documents.length})</CardTitle>
                <Button
                  type="button"
                  size="row"
                  variant="outline"
                  onClick={() => {
                    setEditInitialTab("documents");
                    setEditOpen(true);
                  }}
                >
                  Manage Documents
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              {documents.length === 0 ? (
                <p className="text-[13px] text-[var(--issm-muted)]">
                  No academic documents uploaded yet.
                </p>
              ) : (
                <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                  <table className="academic-table min-w-[680px]">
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
                                onClick={() => openDocumentSignedUrl(doc.id)}
                              />
                              <AcademicIconAction
                                label={`Download ${doc.title}`}
                                icon="download"
                                data-action="DOWNLOAD"
                                data-record-id={doc.id}
                                disabled={docPending}
                                onClick={() => openDocumentSignedUrl(doc.id)}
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

          {complianceSubmissions.length > 0 ? (
            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-[15px]">
                  Document Compliance Submissions ({complianceSubmissions.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-2">
                <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                  <table className="academic-table min-w-[620px]">
                    <thead>
                      <tr>
                        <th>Requirement</th>
                        <th>File</th>
                        <th>Version</th>
                        <th>Status</th>
                        <th className="academic-col-actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {complianceSubmissions.map((sub) => (
                        <tr key={sub.id}>
                          <td className="font-medium">{sub.requirementTitle}</td>
                          <td>{sub.originalFileName}</td>
                          <td>v{sub.version}</td>
                          <td>
                            {ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[sub.status] ?? sub.status}
                          </td>
                          <td className="academic-col-actions">
                            <AcademicIconActions>
                              <AcademicIconAction
                                label={`View ${sub.requirementTitle}`}
                                icon="view"
                                data-action="VIEW"
                                data-record-id={sub.id}
                                disabled={docPending}
                                onClick={() => openComplianceSignedUrl(sub.id)}
                              />
                              <AcademicIconAction
                                label={`Download ${sub.requirementTitle}`}
                                icon="download"
                                data-action="DOWNLOAD"
                                data-record-id={sub.id}
                                disabled={docPending}
                                onClick={() => openComplianceSignedUrl(sub.id)}
                              />
                            </AcademicIconActions>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {activeSection === "admissions" ? (
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-[15px]">Admissions Connection</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-2 text-[13px]">
            {admissionsConnection ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <InfoField label="Admission number" value={admissionsConnection.admissionNumber} />
                <InfoField
                  label="Application number"
                  value={admissionsConnection.applicationNumber}
                />
                <InfoField
                  label="Admission date"
                  value={formatStudentDate(admissionsConnection.admissionDate)}
                />
                <InfoField
                  label="Admission status"
                  value={admissionsConnection.admissionStatus}
                />
                <InfoField
                  label="Handover status"
                  value={admissionsConnection.handoverStatus ?? admissionsConnection.workspaceStatus}
                />
                <InfoField
                  label="Awarding university"
                  value={admissionsConnection.awardingUniversityName ?? "—"}
                />
              </div>
            ) : (
              <p className="text-[var(--issm-muted)]">
                No linked Admissions handover record found for this student (student may have been
                created directly or imported).
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {activeSection === "activity" ? (
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-[15px]">Activity &amp; Audit History</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-2">
            {activity.length === 0 ? (
              <p className="text-[13px] text-[var(--issm-muted)]">
                No recorded activity history available for this student yet.
              </p>
            ) : (
              <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                <table className="academic-table min-w-[600px]">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Action</th>
                      <th>Entity</th>
                      <th>Role</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activity.map((item) => (
                      <tr key={item.id}>
                        <td className="whitespace-nowrap">{formatStudentDateTime(item.createdAt)}</td>
                        <td className="font-medium">{item.actionLabel}</td>
                        <td>{item.entityType}</td>
                        <td>{item.actorRole ?? "—"}</td>
                        <td>{item.reason ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {activeSection === "placements" ? (
        <Card>
          <CardHeader className="p-4 pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-[15px]">Placements &amp; House Readiness</CardTitle>
              <Button asChild size="row" variant="outline">
                <Link href="/academics/admin/placement-data">Open Placement Data</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-4 pt-2 text-[13px]">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <InfoField
                label="Academic house"
                value={
                  placements.houseName
                    ? placements.houseCode
                      ? `${placements.houseCode} — ${placements.houseName}`
                      : placements.houseName
                    : "Not assigned"
                }
              />
              <InfoField label="House mentor" value={placements.mentorName ?? "Not assigned"} />
              {placements.authorized ? (
                <>
                  <InfoField
                    label="Drive registrations"
                    value={String(placements.registrationsCount)}
                  />
                  <InfoField
                    label="Placement offers"
                    value={
                      placements.offersCount > 0
                        ? `${placements.offersCount} (${placements.latestOfferStatus ?? "Recorded"})`
                        : "None recorded"
                    }
                  />
                </>
              ) : (
                <InfoField
                  label="Placement drives"
                  value="Managed in Placements module"
                />
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {editOpen ? (
        <StudentEditDialog
          studentId={student.id}
          initialName={student.full_name}
          initialTab={editInitialTab}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            router.refresh();
            onRefresh?.();
          }}
        />
      ) : null}
    </div>
  );
}

function InfoField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-[11px] font-medium text-[var(--issm-muted)]">{label}</span>
      <p className="mt-0.5 font-medium text-[var(--issm-ink)]">{value}</p>
    </div>
  );
}
