"use client";

import { useEffect, useState } from "react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import {
  loadFacultyProfileModalAction,
  loadStudentAcademicModalAction,
  loadStudentProfileModalAction,
} from "@/server/actions/academic-action-modals";

function label(value: unknown) {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return "—";
  const typed = row as { name?: string; code?: string };
  return typed.name ?? typed.code ?? "—";
}

function semesterSequence(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const sequence = (value as { sequence_no?: number }).sequence_no;
  return typeof sequence === "number" ? sequence : null;
}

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
}: {
  studentId: string;
  onClose: () => void;
}) {
  const { loading, error, data, retry } = useModalLoad(studentId, loadStudentProfileModalAction);
  const student = data?.ok ? data.data.student : null;

  return (
    <AcademicsLargeModal
      title={student ? student.full_name : "View Student"}
      subtitle={student ? (data?.ok ? data.data.statusLabel : undefined) : undefined}
      onClose={onClose}
      loading={loading}
      error={error}
      onRetry={retry}
    >
      {student ? (
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <p>
            <span className="text-[var(--issm-muted)]">Register number</span>
            <br />
            {student.register_number}
          </p>
          <p>
            <span className="text-[var(--issm-muted)]">Official email</span>
            <br />
            {student.official_email}
          </p>
          <p>
            <span className="text-[var(--issm-muted)]">Mobile</span>
            <br />
            {student.mobile ?? "—"}
          </p>
          <p>
            <span className="text-[var(--issm-muted)]">Status</span>
            <br />
            {data?.ok ? data.data.statusLabel : student.status}
          </p>
        </div>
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
}: {
  studentId: string;
  onClose: () => void;
}) {
  const { loading, error, data, retry } = useModalLoad(studentId, loadStudentAcademicModalAction);
  const student = data?.ok ? data.data.student : null;
  const enrolments = data?.ok ? data.data.enrolments : [];
  const current = enrolments.find((row) => row.status === "ACTIVE");

  return (
    <AcademicsLargeModal
      title={student ? `Academic — ${student.full_name}` : "Academic Details"}
      subtitle={student?.register_number}
      onClose={onClose}
      loading={loading}
      error={error}
      onRetry={retry}
    >
      {student ? (
        <div className="space-y-4 text-sm">
          {current ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <p>
                <span className="text-[var(--issm-muted)]">Programme</span>
                <br />
                {label(current.programmes)}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Awarding University</span>
                <br />
                {label(current.admission_awarding_universities) || "—"}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Batch</span>
                <br />
                {label(current.batches)}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Semester</span>
                <br />
                {label(current.semesters)}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Section</span>
                <br />
                {label(current.sections)}
              </p>
              <p>
                <span className="text-[var(--issm-muted)]">Specialization</span>
                <br />
                {specializationAppliesForSemesterSequence(semesterSequence(current.semesters))
                  ? label(current.specializations)
                  : "Not required"}
              </p>
            </div>
          ) : (
            <p className="text-[var(--issm-muted)]">No active enrolment.</p>
          )}
          {enrolments.length > 1 ? (
            <div>
              <h3 className="mb-2 font-semibold">Enrolment history</h3>
              <ul className="space-y-1 text-[13px] text-[var(--issm-muted)]">
                {enrolments.map((row) => (
                  <li key={String(row.id)}>
                    {label(row.programmes)} · {label(row.batches)} · {label(row.semesters)} ·{" "}
                    {String(row.status)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </AcademicsLargeModal>
  );
}
