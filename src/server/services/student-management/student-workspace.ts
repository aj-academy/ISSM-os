import "server-only";

import { isProvenDummyProgrammeCode } from "@/lib/academic/client-programmes";
import { formatAcademicActivityAction } from "@/lib/academic/student-record-helpers";
import {
  calculateAttendancePercentage,
  DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
  isConductedForCalculation,
  normalizeThresholdPercent,
} from "@/lib/attendance/policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assertCanManagePeople } from "@/server/authz/people";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  getAcademicDocumentsService,
  uploadAcademicDocument,
} from "@/server/services/academic-documents/service";
import { getAttendanceThresholdPercent } from "@/server/services/attendance/settings";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import {
  listStudentCampusTransferHistory,
  sessionMayInitiateAcademicCampusTransfer,
} from "@/server/services/campuses/transfer";
import { getStudentById } from "@/server/services/student-management/students";
import type { AcademicComplianceSubmissionStatus, AcademicDocumentAllowedMime } from "@/types/academic-document-compliance";
import type { AcademicDocumentUploadInput } from "@/types/academic-documents";
import type { AcademicMarkEntryStatus } from "@/types/academic-marks";
import type { AttendanceStatus } from "@/types/attendance";
import type {
  StudentAcademicSelectOptions,
  StudentActivityItem,
  StudentAdmissionsConnection,
  StudentAssessmentRecord,
  StudentCompleteRecord,
  StudentComplianceSubmissionSummary,
  StudentCourseSubject,
  StudentEditContext,
  StudentEnrolmentSummary,
  StudentPlacementSummary,
  StudentProfileLazySection,
  StudentSemesterAttendanceSummary,
  StudentSubjectAttendanceSummary,
} from "@/types/student-workspace";

export type { StudentProfileLazySection };

type ServerClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
type Embedded<T> = T | T[] | null | undefined;

function one<T>(value: Embedded<T>): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

async function loadInstitutionAndCampus(
  supabase: ServerClient,
  institutionId: string,
  campusId: string | null,
) {
  const [institutionRes, campusRes] = await Promise.all([
    supabase
      .from("institutions")
      .select("id, name, short_name")
      .eq("id", institutionId)
      .maybeSingle(),
    campusId
      ? supabase
          .from("campuses")
          .select("id, name, code")
          .eq("id", campusId)
          .eq("institution_id", institutionId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  const institutionName = textOrNull(institutionRes.data?.name) ?? "Institution";
  const institutionShortName = textOrNull(institutionRes.data?.short_name);
  let currentCampusLabel = "Not assigned";
  if (campusRes.data) {
    const name = textOrNull(campusRes.data.name);
    const code = textOrNull(campusRes.data.code);
    if (name && code) currentCampusLabel = `${name} (${code})`;
    else currentCampusLabel = name ?? code ?? "Not assigned";
  }
  return { institutionName, institutionShortName, currentCampusLabel };
}

async function loadStudentAccountMeta(
  supabase: ServerClient,
  userId: string | null,
  institutionId: string,
) {
  if (!userId) return { accountStatus: null, lastSignInAt: null };
  const { data } = await supabase
    .from("users")
    .select("status, last_login_at")
    .eq("id", userId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  return {
    accountStatus: textOrNull(data?.status),
    lastSignInAt: textOrNull(data?.last_login_at),
  };
}

async function loadEnrolments(
  supabase: ServerClient,
  studentProfileId: string,
  institutionId: string,
): Promise<StudentEnrolmentSummary[]> {
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select(
      `
      id,
      programme_id,
      batch_id,
      semester_id,
      section_id,
      specialization_id,
      status,
      effective_from,
      effective_to,
      change_reason,
      created_at,
      programmes(name, code),
      batches(name, code, academic_year_id, academic_years(id, name, code)),
      semesters(name, sequence_no),
      sections(name, code, campus_id, campuses(name, code)),
      specializations(name),
      admission_awarding_universities(name, code)
    `,
    )
    .eq("student_profile_id", studentProfileId)
    .eq("institution_id", institutionId)
    .order("effective_from", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    logger.error("Student workspace enrolment load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  return (data ?? []).map((raw) => {
    const row = raw as Record<string, unknown>;
    const programme = one(row.programmes as Embedded<{ name?: string; code?: string }>);
    const batch = one(
      row.batches as Embedded<{
        name?: string;
        code?: string | null;
        academic_year_id?: string | null;
        academic_years?: Embedded<{ id?: string; name?: string; code?: string | null }>;
      }>,
    );
    const academicYear = batch ? one(batch.academic_years) : null;
    const semester = one(
      row.semesters as Embedded<{ name?: string; sequence_no?: number | null }>,
    );
    const section = one(
      row.sections as Embedded<{
        name?: string;
        code?: string | null;
        campus_id?: string | null;
        campuses?: Embedded<{ name?: string; code?: string | null }>;
      }>,
    );
    const sectionCampus = section ? one(section.campuses) : null;
    const specialization = one(row.specializations as Embedded<{ name?: string }>);
    const university = one(
      row.admission_awarding_universities as Embedded<{ name?: string; code?: string | null }>,
    );

    const academicYearLabel = academicYear
      ? academicYear.code && academicYear.name
        ? `${academicYear.code} — ${academicYear.name}`
        : textOrNull(academicYear.name) ?? textOrNull(academicYear.code)
      : null;

    const sectionCampusLabel = sectionCampus
      ? sectionCampus.name && sectionCampus.code
        ? `${sectionCampus.name} (${sectionCampus.code})`
        : textOrNull(sectionCampus.name) ?? textOrNull(sectionCampus.code)
      : null;

    const awardingUniversityName = university
      ? textOrNull(university.name) ?? textOrNull(university.code)
      : null;

    return {
      id: String(row.id),
      programmeId: String(row.programme_id),
      programmeName: String(programme?.name ?? "—"),
      programmeCode: String(programme?.code ?? ""),
      batchId: String(row.batch_id),
      batchName: String(batch?.name ?? "—"),
      batchCode: textOrNull(batch?.code),
      academicYearId: textOrNull(batch?.academic_year_id),
      academicYearLabel,
      semesterId: String(row.semester_id),
      semesterName: String(semester?.name ?? "—"),
      semesterSequence: semester?.sequence_no != null ? Number(semester.sequence_no) : null,
      sectionId: String(row.section_id),
      sectionName: String(section?.name ?? "—"),
      sectionCampusId: textOrNull(section?.campus_id),
      sectionCampusLabel,
      specializationId: textOrNull(row.specialization_id),
      specializationName: textOrNull(specialization?.name),
      awardingUniversityName,
      status: String(row.status) === "ACTIVE" ? "ACTIVE" : "CLOSED",
      effectiveFrom: String(row.effective_from),
      effectiveTo: textOrNull(row.effective_to),
      changeReason: textOrNull(row.change_reason),
      createdAt: String(row.created_at),
    };
  });
}

async function loadSubjectsByEnrolment(
  supabase: ServerClient,
  institutionId: string,
  enrolments: StudentEnrolmentSummary[],
): Promise<Record<string, StudentCourseSubject[]>> {
  const result: Record<string, StudentCourseSubject[]> = {};
  if (enrolments.length === 0) return result;

  const programmeIds = [...new Set(enrolments.map((e) => e.programmeId))];
  const sectionIds = [...new Set(enrolments.map((e) => e.sectionId))];

  const [subjectsRes, assignmentsRes] = await Promise.all([
    supabase
      .from("subjects")
      .select("id, code, name, programme_id, semester_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("programme_id", programmeIds)
      .order("code")
      .limit(500),
    supabase
      .from("faculty_assignments")
      .select(
        "programme_id, batch_id, semester_id, section_id, subject_id, status, faculty_profiles(full_name, employee_id)",
      )
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("section_id", sectionIds)
      .limit(500),
  ]);

  const facultyByPlacementSubject = new Map<string, { fullName: string; employeeId: string | null }>();
  for (const raw of assignmentsRes.data ?? []) {
    const row = raw as Record<string, unknown>;
    const fp = one(row.faculty_profiles as Embedded<{ full_name?: string; employee_id?: string | null }>);
    const key = `${row.programme_id}:${row.batch_id}:${row.semester_id}:${row.section_id}:${row.subject_id}`;
    if (fp?.full_name && !facultyByPlacementSubject.has(key)) {
      facultyByPlacementSubject.set(key, {
        fullName: String(fp.full_name),
        employeeId: textOrNull(fp.employee_id),
      });
    }
  }

  const allSubjects = (subjectsRes.data ?? []).map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    programmeId: String(row.programme_id),
    semesterId: textOrNull(row.semester_id),
  }));

  for (const enrolment of enrolments) {
    const matching = allSubjects.filter(
      (subj) =>
        subj.programmeId === enrolment.programmeId &&
        (subj.semesterId === null || subj.semesterId === enrolment.semesterId),
    );
    result[enrolment.id] = matching.map((subj) => {
      const key = `${enrolment.programmeId}:${enrolment.batchId}:${enrolment.semesterId}:${enrolment.sectionId}:${subj.id}`;
      const fac = facultyByPlacementSubject.get(key);
      return {
        ...subj,
        facultyName: fac?.fullName ?? null,
        facultyEmployeeId: fac?.employeeId ?? null,
      };
    });
  }

  return result;
}

async function loadStudentAttendanceBreakdown(
  supabase: ServerClient,
  studentProfileId: string,
  institutionId: string,
) {
  const [entriesRes, thresholdRaw] = await Promise.all([
    supabase
      .from("academic_attendance_entries")
      .select(
        `
        status,
        academic_attendance_sessions!attendance_session_id!inner(
          mode,
          conduct_status,
          semester_id,
          subject_id,
          semesters(id, name, sequence_no),
          subjects(id, name, code)
        )
      `,
      )
      .eq("student_profile_id", studentProfileId)
      .eq("academic_attendance_sessions.mode", "PERIOD_WISE")
      .eq("academic_attendance_sessions.conduct_status", "CONDUCTED")
      .limit(5000),
    getAttendanceThresholdPercent(institutionId).catch(() => DEFAULT_ATTENDANCE_THRESHOLD_PERCENT),
  ]);

  const threshold = normalizeThresholdPercent(thresholdRaw ?? DEFAULT_ATTENDANCE_THRESHOLD_PERCENT);
  if (entriesRes.error) {
    logger.error("Student attendance breakdown failed", { code: entriesRes.error.code });
    const emptyCalc = calculateAttendancePercentage([], threshold);
    return {
      overall: {
        presentCount: emptyCalc.presentCount,
        absentCount: emptyCalc.absentCount,
        odCount: emptyCalc.odCount,
        attendedCount: emptyCalc.attendedCount,
        countedSessions: emptyCalc.countedSessions,
        percentage: emptyCalc.percentage,
        thresholdPercent: emptyCalc.thresholdPercent,
        meetsThreshold: emptyCalc.meetsThreshold,
        displayPercentage: emptyCalc.displayPercentage,
        statusLabel: emptyCalc.statusLabel,
      },
      bySubject: [] as StudentSubjectAttendanceSummary[],
      bySemester: [] as StudentSemesterAttendanceSummary[],
    };
  }

  const overallStatuses: AttendanceStatus[] = [];
  const bySubject = new Map<
    string,
    { code: string; name: string; statuses: AttendanceStatus[] }
  >();
  const bySemester = new Map<
    string,
    { name: string; sequenceNo: number | null; statuses: AttendanceStatus[] }
  >();

  for (const raw of entriesRes.data ?? []) {
    const row = raw as Record<string, unknown>;
    const sess = one(
      row.academic_attendance_sessions as Embedded<{
        mode?: string;
        conduct_status?: string;
        semester_id?: string | null;
        subject_id?: string | null;
        semesters?: Embedded<{ id?: string; name?: string; sequence_no?: number | null }>;
        subjects?: Embedded<{ id?: string; name?: string; code?: string | null }>;
      }>,
    );
    if (!sess || sess.mode !== "PERIOD_WISE" || !isConductedForCalculation(sess.conduct_status as never)) {
      continue;
    }
    const status = row.status as AttendanceStatus;
    overallStatuses.push(status);

    const subj = one(sess.subjects);
    const subjectId = textOrNull(sess.subject_id) ?? "unassigned";
    const subjectEntry = bySubject.get(subjectId) ?? {
      code: textOrNull(subj?.code) ?? "",
      name: textOrNull(subj?.name) ?? "Subject",
      statuses: [],
    };
    subjectEntry.statuses.push(status);
    bySubject.set(subjectId, subjectEntry);

    const sem = one(sess.semesters);
    const semesterId = textOrNull(sess.semester_id);
    if (semesterId) {
      const semEntry = bySemester.get(semesterId) ?? {
        name: textOrNull(sem?.name) ?? "Semester",
        sequenceNo: sem?.sequence_no != null ? Number(sem.sequence_no) : null,
        statuses: [],
      };
      semEntry.statuses.push(status);
      bySemester.set(semesterId, semEntry);
    }
  }

  const overallCalc = calculateAttendancePercentage(overallStatuses, threshold);

  return {
    overall: {
      presentCount: overallCalc.presentCount,
      absentCount: overallCalc.absentCount,
      odCount: overallCalc.odCount,
      attendedCount: overallCalc.attendedCount,
      countedSessions: overallCalc.countedSessions,
      percentage: overallCalc.percentage,
      thresholdPercent: overallCalc.thresholdPercent,
      meetsThreshold: overallCalc.meetsThreshold,
      displayPercentage: overallCalc.displayPercentage,
      statusLabel: overallCalc.statusLabel,
    },
    bySubject: [...bySubject.entries()]
      .map(([subjectId, entry]) => {
        const calc = calculateAttendancePercentage(entry.statuses, threshold);
        return {
          subjectId,
          subjectCode: entry.code,
          subjectName: entry.name,
          conductedPeriods: calc.countedSessions,
          presentCount: calc.presentCount,
          odCount: calc.odCount,
          absentCount: calc.absentCount,
          percentage: calc.percentage,
          displayPercentage: calc.displayPercentage,
          meetsThreshold: calc.meetsThreshold,
        };
      })
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName)),
    bySemester: [...bySemester.entries()]
      .map(([semesterId, entry]) => {
        const calc = calculateAttendancePercentage(entry.statuses, threshold);
        return {
          semesterId,
          semesterName: entry.name,
          sequenceNo: entry.sequenceNo,
          conductedPeriods: calc.countedSessions,
          presentCount: calc.presentCount,
          odCount: calc.odCount,
          absentCount: calc.absentCount,
          percentage: calc.percentage,
          displayPercentage: calc.displayPercentage,
          meetsThreshold: calc.meetsThreshold,
        };
      })
      .sort((a, b) => (b.sequenceNo ?? 0) - (a.sequenceNo ?? 0)),
  };
}

async function loadStudentAssessmentsAndMarks(
  supabase: ServerClient,
  studentProfileId: string,
  institutionId: string,
  enrolments: StudentEnrolmentSummary[],
): Promise<StudentAssessmentRecord[]> {
  const marksPromise = supabase
    .from("academic_assessment_marks")
    .select(
      `
      entry_status,
      marks_obtained,
      remarks,
      assessment_id,
      academic_assessments!inner(
        id,
        title,
        assessment_type,
        status,
        starts_at,
        maximum_marks,
        marks_status,
        results_published_at,
        programme_id,
        batch_id,
        semester_id,
        section_id,
        subject_id,
        subjects(name, code),
        semesters(name, sequence_no),
        sections(name)
      )
    `,
    )
    .eq("student_profile_id", studentProfileId)
    .eq("institution_id", institutionId)
    .limit(500);

  const sectionIds = [...new Set(enrolments.map((e) => e.sectionId))];
  const assessmentsPromise =
    sectionIds.length > 0
      ? supabase
          .from("academic_assessments")
          .select(
            `
            id,
            title,
            assessment_type,
            status,
            starts_at,
            maximum_marks,
            marks_status,
            results_published_at,
            programme_id,
            batch_id,
            semester_id,
            section_id,
            subject_id,
            subjects(name, code),
            semesters(name, sequence_no),
            sections(name)
          `,
          )
          .eq("institution_id", institutionId)
          .in("section_id", sectionIds)
          .in("status", ["SCHEDULED", "COMPLETED"])
          .order("starts_at", { ascending: false })
          .limit(300)
      : Promise.resolve({ data: [], error: null });

  const [marksRes, assessmentsRes] = await Promise.all([marksPromise, assessmentsPromise]);
  const byAssessmentId = new Map<string, StudentAssessmentRecord>();

  if (!marksRes.error) {
    for (const raw of marksRes.data ?? []) {
      const row = raw as Record<string, unknown>;
      const a = one(
        row.academic_assessments as Embedded<{
          id: string;
          title: string;
          assessment_type: string;
          status: string;
          starts_at: string;
          maximum_marks: number | string;
          marks_status: string | null;
          results_published_at: string | null;
          programme_id: string;
          batch_id: string;
          semester_id: string;
          section_id: string;
          subject_id: string | null;
          subjects?: Embedded<{ name?: string; code?: string | null }>;
          semesters?: Embedded<{ name?: string; sequence_no?: number | null }>;
          sections?: Embedded<{ name?: string }>;
        }>,
      );
      if (!a) continue;
      const subj = one(a.subjects);
      const sem = one(a.semesters);
      const sec = one(a.sections);
      byAssessmentId.set(String(a.id), {
        assessmentId: String(a.id),
        title: String(a.title),
        assessmentType: String(a.assessment_type),
        assessmentStatus: String(a.status),
        startsAt: String(a.starts_at),
        maximumMarks: Number(a.maximum_marks),
        marksStatus: textOrNull(a.marks_status),
        resultsPublishedAt: textOrNull(a.results_published_at),
        programmeId: String(a.programme_id),
        batchId: String(a.batch_id),
        semesterId: String(a.semester_id),
        semesterName: String(sem?.name ?? "—"),
        semesterSequence: sem?.sequence_no != null ? Number(sem.sequence_no) : null,
        sectionId: String(a.section_id),
        sectionName: String(sec?.name ?? "—"),
        subjectId: textOrNull(a.subject_id),
        subjectCode: textOrNull(subj?.code),
        subjectName: String(subj?.name ?? "—"),
        entryStatus: (textOrNull(row.entry_status) as AcademicMarkEntryStatus | null) ?? null,
        marksObtained: row.marks_obtained == null ? null : Number(row.marks_obtained),
        remarks: textOrNull(row.remarks),
      });
    }
  }

  if (!assessmentsRes.error) {
    const enrolledTupleKeys = new Set(
      enrolments.map((e) => `${e.programmeId}:${e.batchId}:${e.semesterId}:${e.sectionId}`),
    );
    for (const raw of assessmentsRes.data ?? []) {
      const a = raw as Record<string, unknown>;
      const id = String(a.id);
      if (byAssessmentId.has(id)) continue;
      const tupleKey = `${a.programme_id}:${a.batch_id}:${a.semester_id}:${a.section_id}`;
      if (!enrolledTupleKeys.has(tupleKey)) continue;
      const subj = one(a.subjects as Embedded<{ name?: string; code?: string | null }>);
      const sem = one(a.semesters as Embedded<{ name?: string; sequence_no?: number | null }>);
      const sec = one(a.sections as Embedded<{ name?: string }>);
      byAssessmentId.set(id, {
        assessmentId: id,
        title: String(a.title),
        assessmentType: String(a.assessment_type),
        assessmentStatus: String(a.status),
        startsAt: String(a.starts_at),
        maximumMarks: Number(a.maximum_marks),
        marksStatus: textOrNull(a.marks_status),
        resultsPublishedAt: textOrNull(a.results_published_at),
        programmeId: String(a.programme_id),
        batchId: String(a.batch_id),
        semesterId: String(a.semester_id),
        semesterName: String(sem?.name ?? "—"),
        semesterSequence: sem?.sequence_no != null ? Number(sem.sequence_no) : null,
        sectionId: String(a.section_id),
        sectionName: String(sec?.name ?? "—"),
        subjectId: textOrNull(a.subject_id),
        subjectCode: textOrNull(subj?.code),
        subjectName: String(subj?.name ?? "—"),
        entryStatus: null,
        marksObtained: null,
        remarks: null,
      });
    }
  }

  return [...byAssessmentId.values()].sort(
    (a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime(),
  );
}

async function loadComplianceSubmissions(
  supabase: ServerClient,
  studentProfileId: string,
  institutionId: string,
): Promise<StudentComplianceSubmissionSummary[]> {
  const { data, error } = await supabase
    .from("academic_document_submissions")
    .select(
      `
      id,
      requirement_id,
      version,
      status,
      original_file_name,
      mime_type,
      file_size_bytes,
      uploaded_at,
      reviewed_at,
      review_reason,
      academic_document_requirements!inner(id, title, category, requirement_level, due_at)
    `,
    )
    .eq("institution_id", institutionId)
    .eq("student_profile_id", studentProfileId)
    .eq("is_current", true)
    .order("uploaded_at", { ascending: false })
    .limit(100);

  if (error) return [];

  return (data ?? []).map((raw) => {
    const row = raw as Record<string, unknown>;
    const req = one(
      row.academic_document_requirements as Embedded<{
        id?: string;
        title?: string;
        category?: string;
        requirement_level?: string;
        due_at?: string | null;
      }>,
    );
    return {
      id: String(row.id),
      requirementId: String(row.requirement_id),
      requirementTitle: String(req?.title ?? "Requirement"),
      category: String(req?.category ?? ""),
      requirementLevel: String(req?.requirement_level ?? "REQUIRED"),
      dueAt: textOrNull(req?.due_at),
      version: Number(row.version ?? 1),
      status: String(row.status) as AcademicComplianceSubmissionStatus,
      originalFileName: String(row.original_file_name),
      mimeType: String(row.mime_type) as AcademicDocumentAllowedMime,
      fileSizeBytes: Number(row.file_size_bytes ?? 0),
      uploadedAt: String(row.uploaded_at),
      reviewedAt: textOrNull(row.reviewed_at),
      reviewReason: textOrNull(row.review_reason),
    };
  });
}

async function loadAdmissionsConnection(
  supabase: ServerClient,
  studentId: string,
  registerNumber: string,
  campusId: string | null,
): Promise<StudentAdmissionsConnection | null> {
  if (!campusId) return null;
  const { data, error } = await supabase.rpc("academics_list_admission_handovers", {
    p_campus_id: campusId,
    p_workspace_status: "ACTIVATED",
    p_search: registerNumber || null,
    p_programme_id: null,
    p_confirmed_from: null,
    p_confirmed_to: null,
    p_limit: 25,
    p_offset: 0,
  });

  if (error || !Array.isArray(data)) return null;
  const match = (data as Array<Record<string, unknown>>).find(
    (row) => textOrNull(row.student_profile_id) === studentId,
  );
  if (!match) return null;

  return {
    confirmationId: String(match.confirmation_id),
    handoverId: textOrNull(match.handover_id),
    admissionNumber: String(match.admission_number ?? ""),
    applicationNumber: String(match.application_number ?? ""),
    admissionDate: textOrNull(match.admission_date),
    admissionStatus: String(match.admission_status ?? ""),
    handoverStatus: textOrNull(match.handover_status),
    workspaceStatus: String(match.workspace_status ?? ""),
    awardingUniversityName: textOrNull(match.awarding_university_name),
    programmeName: String(match.programme_name ?? ""),
  };
}

async function loadStudentActivity(
  supabase: ServerClient,
  institutionId: string,
  entityIds: string[],
): Promise<StudentActivityItem[]> {
  if (entityIds.length === 0) return [];
  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, created_at, action, entity_type, entity_id, actor_role, reason")
    .eq("institution_id", institutionId)
    .in("entity_id", entityIds)
    .order("created_at", { ascending: false })
    .limit(40);

  if (error || !data) return [];

  return data.map((row) => ({
    id: String(row.id),
    createdAt: String(row.created_at),
    action: String(row.action),
    actionLabel: formatAcademicActivityAction(String(row.action)),
    entityType: String(row.entity_type),
    actorRole: textOrNull(row.actor_role),
    reason: textOrNull(row.reason),
    summary: row.reason
      ? `${formatAcademicActivityAction(String(row.action))} — ${String(row.reason)}`
      : formatAcademicActivityAction(String(row.action)),
  }));
}

async function loadStudentPlacementsSummary(
  supabase: ServerClient,
  studentProfileId: string,
  institutionId: string,
): Promise<StudentPlacementSummary> {
  const houseRes = await supabase
    .from("student_house_assignments")
    .select("academic_houses(id, code, name, academic_house_mentor_assignments(status, faculty_user_id))")
    .eq("student_profile_id", studentProfileId)
    .eq("status", "ACTIVE")
    .maybeSingle();

  let houseName: string | null = null;
  let houseCode: string | null = null;
  let mentorName: string | null = null;

  if (!houseRes.error && houseRes.data) {
    const house = one(
      (houseRes.data as Record<string, unknown>).academic_houses as Embedded<{
        id?: string;
        code?: string | null;
        name?: string;
        academic_house_mentor_assignments?: Embedded<{
          status?: string;
          faculty_user_id?: string | null;
        }>;
      }>,
    );
    if (house) {
      houseName = textOrNull(house.name);
      houseCode = textOrNull(house.code);
      const mentors = Array.isArray(house.academic_house_mentor_assignments)
        ? house.academic_house_mentor_assignments
        : house.academic_house_mentor_assignments
          ? [house.academic_house_mentor_assignments]
          : [];
      const mentorUserId = textOrNull(mentors.find((m) => m.status === "ACTIVE")?.faculty_user_id);
      if (mentorUserId) {
        const { data: fp } = await supabase
          .from("faculty_profiles")
          .select("full_name")
          .eq("user_id", mentorUserId)
          .eq("institution_id", institutionId)
          .maybeSingle();
        mentorName = textOrNull(fp?.full_name);
      }
    }
  }

  const [identityRes, registrationsRes, offersRes] = await Promise.all([
    supabase
      .from("placement_student_identities")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("student_profile_id", studentProfileId)
      .maybeSingle(),
    supabase
      .from("placement_registrations")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("student_id", studentProfileId),
    supabase
      .from("placement_offers")
      .select("id, status, offered_role")
      .eq("institution_id", institutionId)
      .eq("student_id", studentProfileId)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);

  const authorized = !registrationsRes.error && !offersRes.error;
  const offers = !offersRes.error ? (offersRes.data ?? []) : [];

  return {
    houseName,
    houseCode,
    mentorName,
    hasPlacementIdentity: Boolean(!identityRes.error && identityRes.data?.id),
    registrationsCount: !registrationsRes.error ? (registrationsRes.count ?? 0) : 0,
    offersCount: offers.length,
    latestOfferStatus: textOrNull(offers[0]?.status),
    latestOfferRole: textOrNull(offers[0]?.offered_role),
    authorized,
  };
}

async function loadCampusScopedAcademicOptions(
  supabase: ServerClient,
  institutionId: string,
  studentCampusId: string | null,
): Promise<{ options: StudentAcademicSelectOptions | null; campusScopeMessage: string | null }> {
  let targetCampusId = studentCampusId;
  if (!targetCampusId) {
    try {
      targetCampusId = await resolveActorCampusId();
    } catch {
      return {
        options: null,
        campusScopeMessage:
          "Assign a campus to this student (or select a campus in the top view) before configuring academic placement.",
      };
    }
  }

  const [programmes, years, batches, semesters, sections, specializations] = await Promise.all([
    supabase
      .from("programmes")
      .select("id, name, code")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(200),
    supabase
      .from("academic_years")
      .select("id, name, code")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("starts_on", { ascending: false })
      .limit(200),
    supabase
      .from("batches")
      .select("id, name, programme_id, academic_year_id, campus_id")
      .eq("institution_id", institutionId)
      .eq("campus_id", targetCampusId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(200),
    supabase
      .from("semesters")
      .select("id, name, programme_id, sequence_no")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("sequence_no")
      .limit(200),
    supabase
      .from("sections")
      .select("id, name, batch_id, semester_id, campus_id")
      .eq("institution_id", institutionId)
      .eq("campus_id", targetCampusId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(400),
    supabase
      .from("specializations")
      .select("id, name, programme_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(200),
  ]);

  if (
    programmes.error ||
    years.error ||
    batches.error ||
    semesters.error ||
    sections.error ||
    specializations.error
  ) {
    throw new AppError("INTERNAL_ERROR", "Academic options could not be loaded.");
  }

  const activeProgrammes = (programmes.data ?? []).filter(
    (row) => !isProvenDummyProgrammeCode(String(row.code ?? "")),
  );
  const activeProgrammeIds = new Set(activeProgrammes.map((row) => row.id));
  const yearLabelById = new Map(
    (years.data ?? []).map((row) => [row.id, `${row.code} — ${row.name}`]),
  );
  const batchYearById = new Map(
    (batches.data ?? []).map((row) => [row.id, textOrNull(row.academic_year_id)]),
  );

  return {
    campusScopeMessage: null,
    options: {
      programmes: activeProgrammes.map((row) => ({
        id: row.id,
        label: `${row.code} — ${row.name}`,
      })),
      academicYears: (years.data ?? []).map((row) => ({
        id: row.id,
        label: `${row.code} — ${row.name}`,
      })),
      batches: (batches.data ?? [])
        .filter((row) => activeProgrammeIds.has(row.programme_id))
        .map((row) => {
          const yearId = textOrNull(row.academic_year_id);
          return {
            id: row.id,
            label: row.name,
            programmeId: row.programme_id,
            academicYearId: yearId,
            academicYearLabel: yearId ? (yearLabelById.get(yearId) ?? null) : null,
          };
        }),
      semesters: (semesters.data ?? [])
        .filter((row) => activeProgrammeIds.has(row.programme_id))
        .map((row) => ({
          id: row.id,
          label: row.name,
          programmeId: row.programme_id,
          sequenceNo: Number(row.sequence_no ?? 0),
        })),
      sections: (sections.data ?? []).map((row) => ({
        id: row.id,
        label: row.name,
        batchId: row.batch_id,
        semesterId: row.semester_id,
        academicYearId: batchYearById.get(row.batch_id) ?? null,
      })),
      specializations: (specializations.data ?? [])
        .filter((row) => activeProgrammeIds.has(row.programme_id))
        .map((row) => ({
          id: row.id,
          label: row.name,
          programmeId: row.programme_id,
        })),
    },
  };
}

function emptyAttendanceBreakdown(): StudentCompleteRecord["attendance"] {
  const emptyCalc = calculateAttendancePercentage(
    [],
    DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
  );
  return {
    overall: {
      presentCount: emptyCalc.presentCount,
      absentCount: emptyCalc.absentCount,
      odCount: emptyCalc.odCount,
      attendedCount: emptyCalc.attendedCount,
      countedSessions: emptyCalc.countedSessions,
      percentage: emptyCalc.percentage,
      thresholdPercent: emptyCalc.thresholdPercent,
      meetsThreshold: emptyCalc.meetsThreshold,
      displayPercentage: emptyCalc.displayPercentage,
      statusLabel: emptyCalc.statusLabel,
    },
    bySubject: [],
    bySemester: [],
  };
}

function emptyPlacementsSummary(): StudentPlacementSummary {
  return {
    houseName: null,
    houseCode: null,
    mentorName: null,
    hasPlacementIdentity: false,
    registrationsCount: 0,
    offersCount: 0,
    latestOfferStatus: null,
    latestOfferRole: null,
    authorized: false,
  };
}

/**
 * Essential profile payload for modal open — skips attendance/marks/documents/
 * admissions/placements until those tabs are requested.
 */
export async function loadStudentProfileOverview(
  studentId: string,
): Promise<StudentCompleteRecord> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const student = (await getStudentById(studentId)) as StudentCompleteRecord["student"];
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const currentCampusId = textOrNull(student.current_campus_id);

  const [instCampus, accountMeta, enrolments, transferHistory] = await Promise.all([
    loadInstitutionAndCampus(supabase, institutionId, currentCampusId),
    loadStudentAccountMeta(supabase, student.user_id, institutionId),
    loadEnrolments(supabase, student.id, institutionId),
    listStudentCampusTransferHistory(student.id).catch(() => []),
  ]);

  const subjectsByEnrolmentId = await loadSubjectsByEnrolment(
    supabase,
    institutionId,
    enrolments,
  );

  return {
    student,
    institutionName: instCampus.institutionName,
    institutionShortName: instCampus.institutionShortName,
    currentCampusId,
    currentCampusLabel: instCampus.currentCampusLabel,
    accountStatus: accountMeta.accountStatus,
    lastSignInAt: accountMeta.lastSignInAt,
    enrolments,
    currentEnrolment: enrolments.find((row) => row.status === "ACTIVE") ?? null,
    subjectsByEnrolmentId,
    attendance: emptyAttendanceBreakdown(),
    assessments: [],
    documents: [],
    complianceSubmissions: [],
    admissionsConnection: null,
    transferHistory,
    activity: [],
    placements: emptyPlacementsSummary(),
    mayTransfer: sessionMayInitiateAcademicCampusTransfer(session),
  };
}

export async function loadStudentProfileSection(
  studentId: string,
  section: StudentProfileLazySection,
): Promise<Partial<StudentCompleteRecord>> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const student = (await getStudentById(studentId)) as StudentCompleteRecord["student"];
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const currentCampusId = textOrNull(student.current_campus_id);

  if (section === "attendance") {
    return {
      attendance: await loadStudentAttendanceBreakdown(supabase, student.id, institutionId),
    };
  }

  if (section === "assessments") {
    const enrolments = await loadEnrolments(supabase, student.id, institutionId);
    return {
      assessments: await loadStudentAssessmentsAndMarks(
        supabase,
        student.id,
        institutionId,
        enrolments,
      ),
    };
  }

  if (section === "documents") {
    const [docsResult, complianceSubmissions] = await Promise.all([
      getAcademicDocumentsService()
        .listDocuments("ACADEMIC_ADMIN", {
          ownerType: "STUDENT",
          ownerProfileId: student.id,
          page: 1,
          pageSize: 100,
        })
        .catch(() => ({
          persistence: "UNAVAILABLE" as const,
          items: [],
          total: 0,
          message: null,
        })),
      loadComplianceSubmissions(supabase, student.id, institutionId),
    ]);
    return {
      documents: docsResult.items,
      complianceSubmissions,
    };
  }

  if (section === "admissions") {
    return {
      admissionsConnection: await loadAdmissionsConnection(
        supabase,
        student.id,
        student.register_number,
        currentCampusId,
      ),
    };
  }

  if (section === "placements") {
    return {
      placements: await loadStudentPlacementsSummary(supabase, student.id, institutionId),
    };
  }

  // activity
  const enrolments = await loadEnrolments(supabase, student.id, institutionId);
  const entityIds = [student.id, ...enrolments.map((e) => e.id)];
  return {
    activity: await loadStudentActivity(supabase, institutionId, entityIds),
  };
}

export async function loadStudentCompleteRecord(
  studentId: string,
): Promise<StudentCompleteRecord> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const student = (await getStudentById(studentId)) as StudentCompleteRecord["student"];
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const currentCampusId = textOrNull(student.current_campus_id);

  const [
    instCampus,
    accountMeta,
    enrolments,
    attendance,
    docsResult,
    complianceSubmissions,
    admissionsConnection,
    transferHistory,
    placements,
  ] = await Promise.all([
    loadInstitutionAndCampus(supabase, institutionId, currentCampusId),
    loadStudentAccountMeta(supabase, student.user_id, institutionId),
    loadEnrolments(supabase, student.id, institutionId),
    loadStudentAttendanceBreakdown(supabase, student.id, institutionId),
    getAcademicDocumentsService()
      .listDocuments("ACADEMIC_ADMIN", {
        ownerType: "STUDENT",
        ownerProfileId: student.id,
        page: 1,
        pageSize: 100,
      })
      .catch(() => ({ persistence: "UNAVAILABLE" as const, items: [], total: 0, message: null })),
    loadComplianceSubmissions(supabase, student.id, institutionId),
    loadAdmissionsConnection(supabase, student.id, student.register_number, currentCampusId),
    listStudentCampusTransferHistory(student.id).catch(() => []),
    loadStudentPlacementsSummary(supabase, student.id, institutionId),
  ]);

  const [subjectsByEnrolmentId, assessments] = await Promise.all([
    loadSubjectsByEnrolment(supabase, institutionId, enrolments),
    loadStudentAssessmentsAndMarks(supabase, student.id, institutionId, enrolments),
  ]);

  const entityIds = [
    student.id,
    ...enrolments.map((e) => e.id),
    ...docsResult.items.map((d) => d.id),
  ];
  const activity = await loadStudentActivity(supabase, institutionId, entityIds);

  return {
    student,
    institutionName: instCampus.institutionName,
    institutionShortName: instCampus.institutionShortName,
    currentCampusId,
    currentCampusLabel: instCampus.currentCampusLabel,
    accountStatus: accountMeta.accountStatus,
    lastSignInAt: accountMeta.lastSignInAt,
    enrolments,
    currentEnrolment: enrolments.find((row) => row.status === "ACTIVE") ?? null,
    subjectsByEnrolmentId,
    attendance,
    assessments,
    documents: docsResult.items,
    complianceSubmissions,
    admissionsConnection,
    transferHistory,
    activity,
    placements,
    mayTransfer: sessionMayInitiateAcademicCampusTransfer(session),
  };
}

export async function loadStudentEditContext(
  studentId: string,
): Promise<StudentEditContext> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const student = (await getStudentById(studentId)) as StudentEditContext["student"];
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const currentCampusId = textOrNull(student.current_campus_id);

  const [instCampus, accountMeta, enrolments, academicOptionsRes, docsResult, complianceSubmissions] =
    await Promise.all([
      loadInstitutionAndCampus(supabase, institutionId, currentCampusId),
      loadStudentAccountMeta(supabase, student.user_id, institutionId),
      loadEnrolments(supabase, student.id, institutionId),
      loadCampusScopedAcademicOptions(supabase, institutionId, currentCampusId),
      getAcademicDocumentsService()
        .listDocuments("ACADEMIC_ADMIN", {
          ownerType: "STUDENT",
          ownerProfileId: student.id,
          page: 1,
          pageSize: 100,
        })
        .catch(() => ({ persistence: "UNAVAILABLE" as const, items: [], total: 0, message: null })),
      loadComplianceSubmissions(supabase, student.id, institutionId),
    ]);

  const currentEnrolment = enrolments.find((row) => row.status === "ACTIVE") ?? null;
  const subjectsMap = currentEnrolment
    ? await loadSubjectsByEnrolment(supabase, institutionId, [currentEnrolment])
    : {};

  return {
    student,
    institutionName: instCampus.institutionName,
    currentCampusId,
    currentCampusLabel: instCampus.currentCampusLabel,
    accountStatus: accountMeta.accountStatus,
    enrolments,
    currentEnrolment,
    currentSubjects: currentEnrolment ? (subjectsMap[currentEnrolment.id] ?? []) : [],
    academicOptions: academicOptionsRes.options,
    campusScopeMessage: academicOptionsRes.campusScopeMessage,
    documents: docsResult.items,
    complianceSubmissions,
    canUploadDocuments: student.status === "ACTIVE",
    canArchiveDocuments: true,
  };
}

export async function replaceStudentAcademicDocument(input: {
  studentProfileId: string;
  previousDocumentId: string;
  category: AcademicDocumentUploadInput["category"];
  title: string;
  description?: string | null;
  fileName: string;
  mimeType: string;
  byteSize: number;
  bytes: Uint8Array;
}) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  await getStudentById(input.studentProfileId);

  const docsService = getAcademicDocumentsService();
  const existing = await docsService.getDocument("ACADEMIC_ADMIN", input.previousDocumentId);
  if (!existing.ok) {
    throw new AppError("NOT_FOUND", existing.message);
  }
  if (
    existing.data.ownerType !== "STUDENT" ||
    existing.data.ownerProfileId !== input.studentProfileId
  ) {
    throw new AppError("FORBIDDEN", "This document does not belong to the selected student.");
  }

  const uploaded = await uploadAcademicDocument(
    {
      ownerType: "STUDENT",
      ownerProfileId: input.studentProfileId,
      category: input.category,
      title: input.title,
      description: input.description ?? null,
      fileName: input.fileName,
      mimeType: input.mimeType,
      byteSize: input.byteSize,
    },
    input.bytes,
  );
  if (!uploaded.ok) {
    throw new AppError("VALIDATION_ERROR", uploaded.message);
  }

  if (existing.data.status === "ACTIVE") {
    const archived = await docsService.archiveDocument(
      "ACADEMIC_ADMIN",
      input.previousDocumentId,
    );
    if (!archived.ok) {
      logger.error("Replace document uploaded replacement but failed to archive prior row", {
        previousDocumentId: input.previousDocumentId,
        newDocumentId: uploaded.data.id,
      });
    }
  }

  return uploaded.data;
}
