"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Play,
  Search,
} from "lucide-react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { StudentsSectionNav } from "@/components/academic/students-section-nav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  activateAdmissionsStudentForAcademicsAction,
  getAcademicsAdmissionsHandoverAction,
} from "@/server/actions/academics-admission-handover";
import type {
  AcademicsAdmissionHandoverDetail,
  AcademicsAdmissionHandoverListItem,
  AcademicsHandoverWorkspaceStatus,
} from "@/types/academics-admission-handover";

const TABS: { key: AcademicsHandoverWorkspaceStatus; label: string; empty: string }[] = [
  {
    key: "AWAITING_SETUP",
    label: "Awaiting Setup",
    empty: "No admitted students are waiting for academic setup.",
  },
  {
    key: "READY",
    label: "Ready",
    empty: "No students are currently ready for activation.",
  },
  {
    key: "ACTIVATED",
    label: "Activated",
    empty: "No students have been activated from Admissions yet.",
  },
  {
    key: "EXCEPTIONS",
    label: "Exceptions",
    empty: "No handover issues require attention.",
  },
];

function statusBadge(status: AcademicsHandoverWorkspaceStatus) {
  switch (status) {
    case "READY":
      return "bg-emerald-50 text-emerald-800";
    case "AWAITING_SETUP":
      return "bg-amber-50 text-amber-800";
    case "ACTIVATED":
      return "bg-sky-50 text-sky-800";
    default:
      return "bg-rose-50 text-rose-800";
  }
}

export function AcademicsAdmissionsHandoverWorkspace({
  items,
  total,
  page,
  pageSize,
  search,
  workspaceStatus,
  loadError,
}: {
  items: AcademicsAdmissionHandoverListItem[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  workspaceStatus: AcademicsHandoverWorkspaceStatus;
  loadError?: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<AcademicsAdmissionHandoverDetail | null>(null);
  const [confirmActivate, setConfirmActivate] = useState(false);
  const [searchDraft, setSearchDraft] = useState(search);

  const emptyCopy = useMemo(
    () => TABS.find((tab) => tab.key === workspaceStatus)?.empty ?? "No records found.",
    [workspaceStatus],
  );

  function hrefFor(next: {
    page?: number;
    search?: string;
    status?: AcademicsHandoverWorkspaceStatus;
  }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? workspaceStatus);
    return `/academics/admin/students/handover?${params.toString()}`;
  }

  function openReview(confirmationId: string) {
    setDetail(null);
    setConfirmActivate(false);
    setDetailLoading(true);
    startTransition(async () => {
      const result = await getAcademicsAdmissionsHandoverAction({ confirmationId });
      setDetailLoading(false);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setDetail(result.detail);
    });
  }

  function activate() {
    if (!detail) return;
    startTransition(async () => {
      const result = await activateAdmissionsStudentForAcademicsAction({
        confirmationId: detail.confirmationId,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      setConfirmActivate(false);
      setDetail(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <StudentsSectionNav active="handover" />

      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">
          Admissions Handover
        </h1>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Review confirmed Admissions students, check academic readiness, and activate them into
          Academics. Academic intake mapping is configured by Admissions.
        </p>
      </div>

      <div className="flex flex-wrap gap-1">
        {TABS.map((tab) => {
          const active = tab.key === workspaceStatus;
          return (
            <Link
              key={tab.key}
              href={hrefFor({ status: tab.key, page: 1 })}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-[12px] font-medium ${
                active
                  ? "bg-[var(--issm-ink)] text-white"
                  : "bg-white text-[var(--issm-muted)] ring-1 ring-[var(--issm-line)]"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          router.push(hrefFor({ search: searchDraft, page: 1 }));
        }}
      >
        <div className="min-w-[220px] flex-1">
          <label className="mb-1 block text-[12px] text-[var(--issm-muted)]">Search</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--issm-muted)]" />
            <Input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              className="pl-8"
              placeholder="Name, admission ref, email"
            />
          </div>
        </div>
        <Button type="submit" variant="outline" className="cursor-pointer">
          Search
        </Button>
      </form>

      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div className="overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white">
        <table className="min-w-full text-left text-[13px]">
          <thead className="bg-[#f7f8fb] text-[12px] text-[var(--issm-muted)]">
            <tr>
              <th className="px-3 py-2 font-medium">Student</th>
              <th className="px-3 py-2 font-medium">Admission Ref</th>
              <th className="px-3 py-2 font-medium">Programme</th>
              <th className="px-3 py-2 font-medium">Admission Date</th>
              <th className="px-3 py-2 font-medium">Academic Readiness</th>
              <th className="px-3 py-2 font-medium">Section</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-[var(--issm-muted)]">
                  {emptyCopy}
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr key={row.confirmationId} className="border-t border-[var(--issm-line)]">
                  <td className="px-3 py-2 font-medium text-[var(--issm-ink)]">
                    {row.studentName}
                  </td>
                  <td className="px-3 py-2">{row.admissionNumber}</td>
                  <td className="px-3 py-2">{row.programmeName || "—"}</td>
                  <td className="px-3 py-2">{row.admissionDate || "—"}</td>
                  <td className="px-3 py-2">{row.readinessSummary}</td>
                  <td className="px-3 py-2">{row.sectionName || "—"}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadge(row.workspaceStatus)}`}
                    >
                      {row.workspaceStatus.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {row.workspaceStatus === "ACTIVATED" && row.studentProfileId ? (
                      <Link
                        href={`/academics/admin/students/${row.studentProfileId}`}
                        className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[var(--issm-ink)] underline-offset-2 hover:underline"
                        title="View Student"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View Student
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[var(--issm-ink)] underline-offset-2 hover:underline"
                        onClick={() => openReview(row.confirmationId)}
                        title="Review"
                      >
                        {row.workspaceStatus === "READY" ? (
                          <Play className="h-3.5 w-3.5" />
                        ) : row.workspaceStatus === "EXCEPTIONS" ? (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        Review
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <AcademicPagination
        page={page}
        pageCount={Math.max(1, Math.ceil(total / pageSize))}
        total={total}
        previousHref={hrefFor({ page: Math.max(1, page - 1) })}
        nextHref={hrefFor({ page: page + 1 })}
      />

      {(detailLoading || detail) && (
        <AcademicsLargeModal
          title={detail ? detail.studentName : "Handover review"}
          description="Confirmed admission details and academic readiness"
          onClose={() => {
            if (pending) return;
            setDetail(null);
            setConfirmActivate(false);
          }}
          loading={detailLoading && !detail}
        >
          {detail ? (
            <div className="space-y-5">
              <section className="space-y-2">
                <h2 className="text-[14px] font-semibold text-[var(--issm-ink)]">
                  Admission Details
                </h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    ["Student Name", detail.studentName],
                    ["Admission Reference", detail.admissionNumber],
                    ["Application Reference", detail.applicationNumber],
                    ["Email", detail.email],
                    ["Mobile", detail.mobile || "—"],
                    ["Programme", detail.programmeName || "—"],
                    ["Admission Date", detail.admissionDate || "—"],
                    ["Admission Status", detail.admissionStatus],
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2"
                    >
                      <p className="text-[11px] text-[var(--issm-muted)]">{label}</p>
                      <p className="text-[13px] text-[var(--issm-ink)]">{value}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-2">
                <h2 className="text-[14px] font-semibold text-[var(--issm-ink)]">
                  Academic Mapping
                </h2>
                <p className="text-[12px] text-[var(--issm-muted)]">{detail.mappingNote}</p>
                {!detail.mappingPresent ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-[13px] text-amber-900">
                    Admissions setup required. Academic mapping for this admissions intake has not
                    been completed. Contact Admissions Admin to configure this intake.
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {[
                      ["Programme", detail.programmeName || "—"],
                      ["Academic Year", detail.academicYearLabel || "—"],
                      ["Semester", detail.semesterName || "—"],
                      ["Section", detail.sectionName || "—"],
                      ["Handover Status", detail.handoverStatus || "Not started"],
                      ["Readiness", detail.readinessSummary],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2"
                      >
                        <p className="text-[11px] text-[var(--issm-muted)]">{label}</p>
                        <p className="text-[13px] text-[var(--issm-ink)]">{value}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {detail.workspaceStatus === "EXCEPTIONS" ? (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-3 text-[13px] text-rose-900">
                  {detail.failureCode?.startsWith("IDENTITY_")
                    ? "Student identity requires review."
                    : detail.readinessSummary}
                  <p className="mt-1 text-[12px]">Admissions review required.</p>
                </div>
              ) : null}

              {detail.workspaceStatus === "READY" ? (
                <div className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3">
                  <p className="inline-flex items-center gap-1 text-[13px] font-medium text-emerald-900">
                    <CheckCircle2 className="h-4 w-4" />
                    Ready for Academic Activation
                  </p>
                  {!confirmActivate ? (
                    <Button
                      type="button"
                      className="cursor-pointer"
                      disabled={pending}
                      onClick={() => setConfirmActivate(true)}
                    >
                      Activate in Academics
                    </Button>
                  ) : (
                    <div className="space-y-2 rounded-md bg-white px-3 py-3 text-[13px]">
                      <p className="font-medium">Confirm activation</p>
                      <ul className="space-y-1 text-[var(--issm-muted)]">
                        <li>Student: {detail.studentName}</li>
                        <li>Programme: {detail.programmeName || "—"}</li>
                        <li>Academic Year: {detail.academicYearLabel || "—"}</li>
                        <li>Semester: {detail.semesterName || "—"}</li>
                        <li>Section: {detail.sectionName || "—"}</li>
                      </ul>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          type="button"
                          className="cursor-pointer"
                          disabled={pending}
                          onClick={activate}
                        >
                          {pending ? (
                            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                          ) : null}
                          Confirm Activate
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="cursor-pointer"
                          disabled={pending}
                          onClick={() => setConfirmActivate(false)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

              {detail.workspaceStatus === "ACTIVATED" && detail.studentProfileId ? (
                <Link
                  href={`/academics/admin/students/${detail.studentProfileId}`}
                  className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-medium text-[var(--issm-ink)] underline-offset-2 hover:underline"
                >
                  <Eye className="h-4 w-4" />
                  View Student
                </Link>
              ) : null}
            </div>
          ) : null}
        </AcademicsLargeModal>
      )}
    </div>
  );
}
