"use client";

import { useEffect, useState } from "react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { StudentAcademicRecordView } from "@/components/academic/student-academic-record-view";
import { Button } from "@/components/ui/button";
import {
  StudentProfileDetailView,
  type StudentProfileSection,
} from "@/components/academic/student-profile-detail-view";
import { loadFacultyProfileModalAction } from "@/server/actions/academic-action-modals";
import {
  loadStudentProfileOverviewAction,
  loadStudentProfileSectionAction,
} from "@/server/actions/student-workspace";
import { STUDENT_STATUS_LABELS } from "@/types/people";
import type {
  StudentCompleteRecord,
  StudentProfileLazySection,
} from "@/types/student-workspace";

type LoadResult<T> = { ok: true; data: T } | { ok: false; message: string };

function sectionToLazy(section: StudentProfileSection): StudentProfileLazySection | null {
  if (section === "overview" || section === "academic") return null;
  return section;
}

/** Client-tab request dedupe only (never shared across accounts/sessions). */
const clientOverviewInflight = new Map<string, Promise<LoadResult<StudentCompleteRecord>>>();
const clientSectionInflight = new Map<
  string,
  Promise<LoadResult<Partial<StudentCompleteRecord>>>
>();

function loadOverviewDeduped(studentId: string) {
  const existing = clientOverviewInflight.get(studentId);
  if (existing) return existing;
  const promise = loadStudentProfileOverviewAction(studentId).finally(() => {
    clientOverviewInflight.delete(studentId);
  });
  clientOverviewInflight.set(studentId, promise);
  return promise;
}

function loadSectionDeduped(studentId: string, section: StudentProfileLazySection) {
  const key = `${studentId}:${section}`;
  const existing = clientSectionInflight.get(key);
  if (existing) return existing;
  const promise = loadStudentProfileSectionAction(studentId, section).finally(() => {
    clientSectionInflight.delete(key);
  });
  clientSectionInflight.set(key, promise);
  return promise;
}

function useModalLoad<T>(id: string, loader: (id: string) => Promise<LoadResult<T>>) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<LoadResult<T> | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void loader(id).then((result) => {
      if (cancelled) return;
      setData(result);
      setLoading(false);
      setError(result.ok ? null : result.message);
    });
    return () => {
      cancelled = true;
    };
  }, [id, loader, reloadKey]);

  function retry() {
    setLoading(true);
    setError(null);
    setReloadKey((key) => key + 1);
  }

  return { loading, error, data, retry };
}

function useStudentProfileModal(studentId: string) {
  const [reloadKey, setReloadKey] = useState(0);
  const [requestId, setRequestId] = useState(studentId);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<StudentCompleteRecord | null>(null);
  const [sectionPending, setSectionPending] = useState<StudentProfileLazySection | null>(null);
  const [loadedSections, setLoadedSections] = useState<StudentProfileLazySection[]>([]);

  if (studentId !== requestId) {
    setRequestId(studentId);
    setError(null);
    setRecord(null);
    setSectionPending(null);
    setLoadedSections([]);
  }

  const loading = record === null && error === null;

  useEffect(() => {
    let cancelled = false;
    void loadOverviewDeduped(studentId).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setError(result.message);
        setRecord(null);
        return;
      }
      setError(null);
      setLoadedSections([]);
      setRecord(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId, reloadKey]);

  async function ensureSection(section: StudentProfileSection) {
    const lazy = sectionToLazy(section);
    if (!lazy || !record || loadedSections.includes(lazy)) return;
    setSectionPending(lazy);
    const result = await loadSectionDeduped(studentId, lazy);
    if (result.ok) {
      setLoadedSections((prev) => (prev.includes(lazy) ? prev : [...prev, lazy]));
      setRecord((prev) => (prev ? { ...prev, ...result.data } : prev));
    } else {
      setError(result.message);
    }
    setSectionPending(null);
  }

  function retry() {
    setError(null);
    setRecord(null);
    setSectionPending(null);
    setLoadedSections([]);
    setReloadKey((key) => key + 1);
  }

  return { loading, error, record, sectionPending, ensureSection, retry };
}

export function StudentProfileActionModal({
  studentId,
  onClose,
  onOpenAcademicRecord,
}: {
  studentId: string;
  onClose: () => void;
  onOpenAcademicRecord?: (studentId: string) => void;
}) {
  const { loading, error, record, sectionPending, ensureSection, retry } =
    useStudentProfileModal(studentId);

  return (
    <AcademicsLargeModal
      title={record ? record.student.full_name : "Student Profile"}
      subtitle={
        record
          ? `${record.student.register_number} · ${STUDENT_STATUS_LABELS[record.student.status] ?? record.student.status}`
          : undefined
      }
      onClose={onClose}
      loading={loading}
      error={error}
      onRetry={retry}
    >
      {record ? (
        <StudentProfileDetailView
          record={record}
          inModal
          sectionPending={sectionPending}
          onSectionChange={(section) => {
            void ensureSection(section);
          }}
          onOpenAcademicRecord={
            onOpenAcademicRecord ? () => onOpenAcademicRecord(studentId) : undefined
          }
          onRefresh={retry}
        />
      ) : null}
    </AcademicsLargeModal>
  );
}

export function FacultyProfileActionModal({
  facultyId,
  onClose,
  onEditAssignments,
}: {
  facultyId: string;
  onClose: () => void;
  onEditAssignments?: (facultyId: string, facultyName: string) => void;
}) {
  const { loading, error, data, retry } = useModalLoad(facultyId, loadFacultyProfileModalAction);
  const row = data?.ok ? data.data.faculty : null;

  return (
    <AcademicsLargeModal
      title={row ? row.full_name : "View Faculty"}
      subtitle={row ? row.status : undefined}
      onClose={onClose}
      loading={loading}
      error={error}
      onRetry={retry}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose}>
            Close
          </Button>
          {row && onEditAssignments ? (
            <Button
              type="button"
              size="compact"
              onClick={() => onEditAssignments(row.id, row.full_name)}
            >
              Edit Assignments
            </Button>
          ) : null}
        </>
      }
    >
      {row ? (
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <p>
            <span className="text-[var(--issm-muted)]">Employee ID</span>
            <br />
            {row.employee_id}
          </p>
          <p>
            <span className="text-[var(--issm-muted)]">Official email</span>
            <br />
            {row.official_email}
          </p>
          <p>
            <span className="text-[var(--issm-muted)]">Phone</span>
            <br />
            {row.phone ?? "—"}
          </p>
          <p>
            <span className="text-[var(--issm-muted)]">Department</span>
            <br />
            {row.department ?? "—"}
          </p>
          <p>
            <span className="text-[var(--issm-muted)]">Designation</span>
            <br />
            {row.designation ?? "—"}
          </p>
        </div>
      ) : null}
    </AcademicsLargeModal>
  );
}

export function StudentAcademicActionModal({
  studentId,
  onClose,
  onOpenProfile,
}: {
  studentId: string;
  onClose: () => void;
  onOpenProfile?: (studentId: string) => void;
}) {
  const { loading, error, record, sectionPending, ensureSection, retry } =
    useStudentProfileModal(studentId);

  useEffect(() => {
    if (!record) return;
    // Academic record modal needs assessments/marks; enrolments already in overview.
    void ensureSection("assessments");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once overview is ready
  }, [record?.student.id]);

  return (
    <AcademicsLargeModal
      title={record ? `Academic Record — ${record.student.full_name}` : "Academic Record"}
      subtitle={record ? record.student.register_number : undefined}
      onClose={onClose}
      loading={loading}
      error={error}
      onRetry={retry}
    >
      {record ? (
        <div className="space-y-4">
          {sectionPending ? (
            <p className="text-[12px] text-[var(--issm-muted)]">Loading academic details…</p>
          ) : null}
          {record.currentEnrolment ? (
            <div className="rounded-lg border border-[var(--issm-line)] bg-[#f8fafc] px-3 py-2 text-[12px] text-[var(--issm-muted)]">
              <span className="font-medium text-[var(--issm-ink)]">Awarding University:</span>{" "}
              {record.currentEnrolment.awardingUniversityName ?? "—"}
            </div>
          ) : null}
          <StudentAcademicRecordView
            record={record}
            inModal
            onOpenProfile={onOpenProfile ? () => onOpenProfile(studentId) : undefined}
          />
        </div>
      ) : null}
    </AcademicsLargeModal>
  );
}
