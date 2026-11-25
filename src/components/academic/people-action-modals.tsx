"use client";

import { useEffect, useState } from "react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { StudentAcademicRecordView } from "@/components/academic/student-academic-record-view";
import { StudentProfileDetailView } from "@/components/academic/student-profile-detail-view";
import { loadFacultyProfileModalAction } from "@/server/actions/academic-action-modals";
import { loadStudentCompleteRecordAction } from "@/server/actions/student-workspace";
import { STUDENT_STATUS_LABELS } from "@/types/people";

type LoadResult<T> = { ok: true; data: T } | { ok: false; message: string };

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

export function StudentProfileActionModal({
  studentId,
  onClose,
  onOpenAcademicRecord,
}: {
  studentId: string;
  onClose: () => void;
  onOpenAcademicRecord?: (studentId: string) => void;
}) {
  const { loading, error, data, retry } = useModalLoad(
    studentId,
    loadStudentCompleteRecordAction,
  );
  const record = data?.ok ? data.data : null;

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
}: {
  facultyId: string;
  onClose: () => void;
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
  const { loading, error, data, retry } = useModalLoad(
    studentId,
    loadStudentCompleteRecordAction,
  );
  const record = data?.ok ? data.data : null;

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
