"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  AcademicIconAction,
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { StudentsSectionNav } from "@/components/academic/students-section-nav";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import {
  academicsHandoverStatusLabel,
  academicsSetupStatusLabel,
} from "@/lib/academic/admissions-handover-status";
import {
  activateAdmissionsStudentForAcademicsAction,
  getAcademicsAdmissionsHandoverAction,
  updateConfirmedStudentAwardingUniversityAction,
} from "@/server/actions/academics-admission-handover";
import type {
  AcademicsAdmissionHandoverDetail,
  AcademicsAdmissionHandoverListItem,
  AcademicsHandoverWorkspaceStatus,
} from "@/types/academics-admission-handover";

const TABS: { key: AcademicsHandoverWorkspaceStatus; label: string; empty: string }[] = [
  {
    key: "READY",
    label: "Pending intake",
    empty: "No confirmed students are waiting for academic enrolment.",
  },
  {
    key: "AWAITING_SETUP",
    label: "Awaiting allocation",
    empty:
      "Confirmed students stay on Pending intake until batch, semester, section, and house are saved together.",
  },
  {
    key: "ACTIVATED",
    label: "Enrolled",
    empty: "No students have been enrolled from Admissions yet.",
  },
  {
    key: "EXCEPTIONS",
    label: "Exception",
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

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
      <p className="text-[11px] text-[var(--issm-muted)]">{label}</p>
      <p className="text-[13px] text-[var(--issm-ink)]">{value}</p>
    </div>
  );
}

export function AcademicsAdmissionsHandoverWorkspace({
  items,
  total,
  page,
  pageSize,
  search,
  workspaceStatus,
  loadError,
  awardingUniversityOptions = [],
  deskAuthKey = "session",
}: {
  items: AcademicsAdmissionHandoverListItem[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  workspaceStatus: AcademicsHandoverWorkspaceStatus;
  loadError?: string;
  awardingUniversityOptions?: Array<{ id: string; name: string; code: string }>;
  deskAuthKey?: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [jsonPending, setJsonPending] = useState(false);
  const [liveItems, setLiveItems] = useState(items);
  const [liveTotal, setLiveTotal] = useState(total);
  const [livePage, setLivePage] = useState(page);
  const [livePageSize, setLivePageSize] = useState(pageSize);
  const [liveSearch, setLiveSearch] = useState(search);
  const [liveStatus, setLiveStatus] = useState(workspaceStatus);
  const [liveError, setLiveError] = useState(loadError);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<AcademicsAdmissionHandoverDetail | null>(null);
  const [confirmActivate, setConfirmActivate] = useState(false);
  const [selectedHouseId, setSelectedHouseId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [editUniversityId, setEditUniversityId] = useState("");
  const [editUniversityReason, setEditUniversityReason] = useState("");
  const [editUniversityPending, setEditUniversityPending] = useState(false);
  const pageCacheRef = useRef(
    new SoftDeskPageCache<AcademicsAdmissionHandoverListItem>({ ttlMs: 120_000, maxEntries: 32 }),
  );
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);
  const [serverSnap, setServerSnap] = useState({
    items,
    total,
    page,
    pageSize,
    search,
    workspaceStatus,
    loadError,
  });
  if (
    items !== serverSnap.items ||
    total !== serverSnap.total ||
    page !== serverSnap.page ||
    pageSize !== serverSnap.pageSize ||
    search !== serverSnap.search ||
    workspaceStatus !== serverSnap.workspaceStatus ||
    loadError !== serverSnap.loadError
  ) {
    setServerSnap({ items, total, page, pageSize, search, workspaceStatus, loadError });
    setLiveItems(items);
    setLiveTotal(total);
    setLivePage(page);
    setLivePageSize(pageSize);
    setLiveSearch(search);
    setLiveStatus(workspaceStatus);
    setLiveError(loadError);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    if (serverSnap.loadError) return;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-handover" },
      {
        page: serverSnap.page,
        pageSize: serverSnap.pageSize,
        search: serverSnap.search.trim(),
        status: serverSnap.workspaceStatus,
      },
    );
    cache.set(key, {
      rows: serverSnap.items,
      total: serverSnap.total,
      totalExact: true,
    });
  }, [deskAuthKey, serverSnap]);

  const emptyCopy = useMemo(
    () => TABS.find((tab) => tab.key === liveStatus)?.empty ?? "No records found.",
    [liveStatus],
  );
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const columns = useMemo<IssmDataTableColumn<AcademicsAdmissionHandoverListItem>[]>(
    () => [
      { key: "student", label: "Student", getValue: (row) => row.studentName },
      { key: "admission", label: "Admission number", getValue: (row) => row.admissionNumber },
      {
        key: "application",
        label: "Application number",
        getValue: (row) => row.applicationNumber || "",
      },
      { key: "campus", label: "Campus", getValue: (row) => row.campusName || "" },
      { key: "programme", label: "Programme", getValue: (row) => row.programmeName || "" },
      {
        key: "university",
        label: "Awarding university",
        getValue: (row) => row.awardingUniversityName || "University Not Set",
      },
      { key: "admissionDate", label: "Admission date", getValue: (row) => row.admissionDate || "" },
      {
        key: "handoverStatus",
        label: "Handover status",
        getValue: (row) => academicsHandoverStatusLabel(row.handoverStatus),
      },
      {
        key: "setup",
        label: "Academic setup",
        getValue: (row) => academicsSetupStatusLabel(row.workspaceStatus),
      },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );
  const selectedHouse = detail?.houses.find((house) => house.id === selectedHouseId) ?? null;
  const semesterOptions = detail?.allocation.semesters ?? [];
  const sectionOptions =
    detail?.allocation.sections.filter(
      (section) => section.batchId === batchId && section.semesterId === semesterId,
    ) ?? [];
  const universityLabel = detail?.awardingUniversityName || "University Not Set";

  function hrefFor(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: AcademicsHandoverWorkspaceStatus;
  }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? livePage));
    params.set("pageSize", String(next.pageSize ?? livePageSize));
    params.set("search", next.search ?? liveSearch);
    params.set("status", next.status ?? liveStatus);
    return `/academics/admin/students/handover?${params.toString()}`;
  }

  function cacheAuth() {
    return { authKey: deskAuthKey, resource: "academics-handover" };
  }

  async function prefetchHandoverPage(next: {
    page: number;
    pageSize: number;
    search: string;
    status: AcademicsHandoverWorkspaceStatus;
  }) {
    const key = buildSoftDeskPageKey(cacheAuth(), next);
    if (pageCacheRef.current.get(key) || pageCacheRef.current.isInflight(key)) return;
    void pageCacheRef.current.load(key, async () => {
      const res = await fetch("/api/academics/admin/students/handover/page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        rows?: AcademicsAdmissionHandoverListItem[];
        total?: number;
      };
      if (!res.ok || json.ok === false) return null;
      return {
        rows: json.rows ?? [],
        total: Number(json.total ?? 0),
        totalExact: true,
      };
    });
  }

  async function loadHandoverJson(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: AcademicsHandoverWorkspaceStatus;
  }) {
    const nextPage = next.page ?? livePage;
    const nextSize = next.pageSize ?? livePageSize;
    const nextSearch = (next.search ?? liveSearch).trim();
    const nextStatus = next.status ?? liveStatus;

    softReplaceUrl(
      hrefFor({
        page: nextPage,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
      }),
    );

    const key = buildSoftDeskPageKey(cacheAuth(), {
      page: nextPage,
      pageSize: nextSize,
      search: nextSearch,
      status: nextStatus,
    });
    const cached = pageCacheRef.current.get(key);
    if (cached) {
      setLiveItems(cached.rows);
      setLiveTotal(cached.total);
      setLivePage(nextPage);
      setLivePageSize(nextSize);
      setLiveSearch(nextSearch);
      setLiveStatus(nextStatus);
      setLiveError(undefined);
      void prefetchHandoverPage({
        page: nextPage + 1,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
      });
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () => {
        const res = await fetch("/api/academics/admin/students/handover/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            page: nextPage,
            pageSize: nextSize,
            search: nextSearch,
            status: nextStatus,
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          rows?: AcademicsAdmissionHandoverListItem[];
          total?: number;
        };
        if (!res.ok || json.ok === false) {
          throw new Error(json.message || "Handover list could not be loaded.");
        }
        return {
          rows: json.rows ?? [],
          total: Number(json.total ?? 0),
          totalExact: true,
        };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
      setLiveItems(entry.rows);
      setLiveTotal(entry.total);
      setLivePage(nextPage);
      setLivePageSize(nextSize);
      setLiveSearch(nextSearch);
      setLiveStatus(nextStatus);
      setLiveError(undefined);
      void prefetchHandoverPage({
        page: nextPage + 1,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      setLiveError(error instanceof Error ? error.message : "Handover list could not be loaded.");
    } finally {
      if (gen === fetchGenRef.current) setJsonPending(false);
    }
  }

  function onServerQueryChange(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const searchChanged = next.search !== liveSearch;
    if (searchChanged) {
      searchTimer.current = setTimeout(() => {
        void loadHandoverJson({ search: next.search, page: 1, pageSize: next.pageSize });
      }, 300);
      return;
    }
    void loadHandoverJson({
      page: next.page,
      pageSize: next.pageSize,
      search: next.search,
    });
  }

  function openSetup(confirmationId: string) {
    setDetail(null);
    setConfirmActivate(false);
    setSelectedHouseId("");
    setBatchId("");
    setSemesterId("");
    setSectionId("");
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
        houseId: selectedHouseId,
        batchId,
        semesterId,
        sectionId,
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
    <AcademicsDeskPageChrome
      title="Confirmed Admissions Intake"
      backFallbackHref="/academics/admin/students"
      subnav={<StudentsSectionNav active="handover" />}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="m-0 max-w-3xl text-[13px] text-[var(--issm-muted)]">
          Fetch confirmed Admissions students, then select a batch, semester, and section before
          enrolment. Fetch does not activate a student. Campus is not the awarding university.
        </p>
        <Button
          type="button"
          className="h-10 cursor-pointer rounded-[2px]"
          loading={pending}
          loadingLabel="Fetch Confirmed Students"
          onClick={() => startTransition(() => router.refresh())}
        >
          Fetch Confirmed Students
        </Button>
      </div>

      <div className="flex flex-wrap gap-1">
        {TABS.map((tab) => {
          const active = tab.key === liveStatus;
          return (
            <button
              key={tab.key}
              type="button"
              className={`cursor-pointer rounded-md px-3 py-1.5 text-[12px] font-medium ${
                active
                  ? "bg-[var(--issm-ink)] text-white"
                  : "bg-white text-[var(--issm-muted)] ring-1 ring-[var(--issm-line)]"
              }`}
              onClick={() => {
                void loadHandoverJson({ status: tab.key, page: 1 });
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {liveError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-white px-3 py-3">
          <p className="text-sm text-destructive">{liveError}</p>
          <Button
            type="button"
            variant="outline"
            className="cursor-pointer"
            loading={jsonPending || pending}
            loadingLabel="Retry"
            onClick={() => {
              void loadHandoverJson({});
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}

      {liveError ? null : (
        <IssmDataTable
          tableId="academics-admissions-handover"
          className="lead-desk-datatable"
          mode="server"
          columnSort={false}
          preserveDataOnLoading
          rows={liveItems}
          columns={columns}
          getRowKey={(row) => row.confirmationId}
          serverTotal={liveTotal}
          serverPage={livePage}
          serverPageSize={livePageSize}
          serverSearch={liveSearch}
          onServerQueryChange={onServerQueryChange}
          loading={jsonPending}
          hasActiveSearch={Boolean(liveSearch.trim())}
          searchPlaceholder="Name, admission number, or application number"
          emptyMessage={emptyCopy}
          noMatchMessage="No intake records match this search."
          tableClassName="min-w-[960px]"
          renderRow={(row) => (
            <>
              <td className="font-medium text-[var(--issm-ink)]">{row.studentName}</td>
              <td>{row.admissionNumber}</td>
              <td>{row.applicationNumber || "—"}</td>
              <td>{row.campusName || "—"}</td>
              <td>{row.programmeName || "—"}</td>
              <td>{row.awardingUniversityName || "University Not Set"}</td>
              <td>{row.admissionDate || "—"}</td>
              <td>{academicsHandoverStatusLabel(row.handoverStatus)}</td>
              <td>
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadge(row.workspaceStatus)}`}
                >
                  {academicsSetupStatusLabel(row.workspaceStatus)}
                </span>
              </td>
              <td>
                <AcademicIconActions>
                  {row.workspaceStatus === "ACTIVATED" && row.studentProfileId ? (
                    <AcademicIconLink
                      label={`View student ${row.studentName}`}
                      icon="view"
                      href={`/academics/admin/students/${row.studentProfileId}`}
                      data-action="VIEW"
                      data-record-id={row.confirmationId}
                    />
                  ) : (
                    <AcademicIconAction
                      label={`Set up student ${row.studentName}`}
                      icon={
                        row.workspaceStatus === "READY"
                          ? "setup"
                          : row.workspaceStatus === "EXCEPTIONS"
                            ? "warning"
                            : "view"
                      }
                      data-action="SETUP"
                      data-record-id={row.confirmationId}
                      onClick={() => openSetup(row.confirmationId)}
                    />
                  )}
                </AcademicIconActions>
              </td>
            </>
          )}
        />
      )}

      {(detailLoading || detail) && (
        <AcademicsLargeModal
          title={detail ? `Set Up Student — ${detail.studentName}` : "Set Up Student"}
          description="Confirmed admission details and academic readiness"
          onClose={() => {
            if (pending) return;
            setDetail(null);
            setConfirmActivate(false);
            setSelectedHouseId("");
            setBatchId("");
            setSemesterId("");
            setSectionId("");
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
                  <ReadOnlyField label="Name" value={detail.studentName} />
                  <ReadOnlyField label="Admission number" value={detail.admissionNumber} />
                  <ReadOnlyField
                    label="Application number"
                    value={detail.applicationNumber || "—"}
                  />
                  <ReadOnlyField label="Campus" value={detail.campusName || "—"} />
                  <ReadOnlyField label="Programme" value={detail.programmeName || "—"} />
                  <ReadOnlyField label="Awarding university" value={universityLabel} />
                  {awardingUniversityOptions.length > 0 ? (
                    <div className="sm:col-span-2 rounded-md border border-[var(--issm-line)] bg-white px-3 py-3">
                      <p className="text-[11px] font-semibold uppercase text-[var(--issm-muted)]">
                        Correct assigned university
                      </p>
                      <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
                        Academics Head only. Updates the confirmed record and active enrolment in
                        place.
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <label className="block text-[12px] sm:col-span-2">
                          New awarding university
                          <select
                            className="mt-1 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px]"
                            value={editUniversityId}
                            onChange={(event) => setEditUniversityId(event.target.value)}
                          >
                            <option value="">Select university</option>
                            {awardingUniversityOptions.map((university) => (
                              <option key={university.id} value={university.id}>
                                {university.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-[12px] sm:col-span-2">
                          Reason (required)
                          <textarea
                            rows={2}
                            className="mt-1 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px]"
                            value={editUniversityReason}
                            onChange={(event) => setEditUniversityReason(event.target.value)}
                            placeholder="Explain why the assigned university is changing."
                          />
                        </label>
                        <div className="sm:col-span-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={
                              editUniversityPending ||
                              !editUniversityId ||
                              editUniversityReason.trim().length < 10
                            }
                            onClick={() => {
                              if (!detail || !editUniversityId || editUniversityReason.trim().length < 10) return;
                              void (async () => {
                              const accepted = await ask("UPDATE", {
                                title: "Save this university correction?",
                                message: "Are you sure you want to update this information?",
                                confirmLabel: "Update",
                              });
                              if (!accepted) return;
                              setEditUniversityPending(true);
                              void updateConfirmedStudentAwardingUniversityAction({
                                confirmationId: detail.confirmationId,
                                awardingUniversityId: editUniversityId,
                                reason: editUniversityReason.trim(),
                                clientRequestId: `handover-${detail.confirmationId}-${Date.now()}`,
                              }).then((result) => {
                                setEditUniversityPending(false);
                                if (result.ok) {
                                  toast.success(result.message);
                                  setEditUniversityReason("");
                                  router.refresh();
                                  void getAcademicsAdmissionsHandoverAction({
                                    confirmationId: detail.confirmationId,
                                    campusId: detail.campusId,
                                  }).then((refreshed) => {
                                    if (refreshed.ok) setDetail(refreshed.detail);
                                  });
                                } else {
                                  toast.error(result.message);
                                }
                              });
                              })();
                            }}
                           loading={editUniversityPending} loadingLabel="Saving…">
                            Save university correction
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : null}
                  <ReadOnlyField label="Confirmation" value={detail.confirmationId} />
                  <ReadOnlyField label="Admission date" value={detail.admissionDate || "—"} />
                  <ReadOnlyField label="Email" value={detail.email || "—"} />
                  <ReadOnlyField label="Mobile" value={detail.mobile || "—"} />
                </div>
              </section>

              <section className="space-y-2">
                <h2 className="text-[14px] font-semibold text-[var(--issm-ink)]">
                  Academic allocation
                </h2>
                <p className="text-[12px] text-[var(--issm-muted)]">
                  Academics selects batch, semester, section and house during enrolment.
                </p>
                {!detail.awardingUniversityName ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-[13px] text-amber-900">
                    University is not set. Enrolment stays blocked until an authorized correction
                    records the awarding university. This record is not assigned to another university.
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
                      <label htmlFor="intake-batch" className="text-[11px] text-[var(--issm-muted)]">
                        Academic batch
                      </label>
                      <select
                        id="intake-batch"
                        className="mt-1 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px]"
                        value={batchId}
                        onChange={(event) => {
                          setBatchId(event.target.value);
                          setSemesterId("");
                          setSectionId("");
                        }}
                      >
                        <option value="">Select a batch</option>
                        {detail.allocation.batches.map((batch) => (
                          <option key={batch.id} value={batch.id}>
                            {batch.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
                      <label htmlFor="intake-semester" className="text-[11px] text-[var(--issm-muted)]">
                        Semester
                      </label>
                      <select
                        id="intake-semester"
                        className="mt-1 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px]"
                        value={semesterId}
                        onChange={(event) => {
                          setSemesterId(event.target.value);
                          setSectionId("");
                        }}
                      >
                        <option value="">Select a semester</option>
                        {semesterOptions.map((semester) => (
                          <option key={semester.id} value={semester.id}>
                            {semester.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
                      <label htmlFor="intake-section" className="text-[11px] text-[var(--issm-muted)]">
                        Section
                      </label>
                      <select
                        id="intake-section"
                        className="mt-1 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px]"
                        value={sectionId}
                        onChange={(event) => setSectionId(event.target.value)}
                      >
                        <option value="">Select a section</option>
                        {sectionOptions.map((section) => (
                          <option key={section.id} value={section.id}>
                            {section.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <ReadOnlyField
                      label="Handover status"
                      value={academicsHandoverStatusLabel(detail.handoverStatus)}
                    />
                    <ReadOnlyField label="Readiness" value={detail.readinessSummary} />
                    <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
                      <label htmlFor="setup-house" className="text-[11px] text-[var(--issm-muted)]">
                        House
                      </label>
                      <select
                        id="setup-house"
                        className="mt-1 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px]"
                        value={selectedHouseId}
                        onChange={(event) => setSelectedHouseId(event.target.value)}
                      >
                        <option value="">Select a house</option>
                        {detail.houses.map((house) => (
                          <option key={house.id} value={house.id}>
                            {house.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <ReadOnlyField
                      label="House mentor"
                      value={
                        selectedHouse
                          ? (selectedHouse.mentorName ?? "No mentor assigned")
                          : "Select a house to preview the mentor"
                      }
                    />
                    <ReadOnlyField
                      label="Class teacher"
                      value={detail.classTeacherName ?? "No class teacher assigned"}
                    />
                  </div>
                )}
                {detail.awardingUniversityName && detail.allocation.batches.length === 0 ? (
                  <p className="text-[13px] text-amber-900">
                    No academic batch is available for this programme on this campus.
                  </p>
                ) : null}
                <p className="text-[12px] text-[var(--issm-muted)]">
                  Academics selects the batch, semester, and section. Nothing is assigned
                  automatically. House mentor and class teacher are previews.
                </p>
              </section>

              {detail.workspaceStatus === "EXCEPTIONS" ? (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-3 text-[13px] text-rose-900">
                  {detail.failureCode?.startsWith("IDENTITY_")
                    ? "Student identity requires review."
                    : detail.readinessSummary}
                  {detail.failureCode?.startsWith("IDENTITY_") ? (
                    <p className="mt-1 text-[12px]">Admissions review required.</p>
                  ) : null}
                </div>
              ) : null}

              {detail.workspaceStatus === "READY" && detail.awardingUniversityName ? (
                <div className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3">
                  <p className="inline-flex items-center gap-1 text-[13px] font-medium text-emerald-900">
                    <CheckCircle2 className="h-4 w-4" />
                    Ready for enrolment
                  </p>
                  {!detail.linkedUserId && !detail.resolvedUserId && !detail.handoverUserId ? (
                    <p className="text-[12px] text-emerald-900">
                      No student account is linked yet. Enrolment links an existing account or
                      creates one from the confirmed email.
                    </p>
                  ) : null}
                  {!confirmActivate ? (
                    <Button
                      type="button"
                      className="cursor-pointer"
                      disabled={pending || !selectedHouseId || !batchId || !semesterId || !sectionId}
                      onClick={() => setConfirmActivate(true)}
                    >
                      Enrol & Activate
                    </Button>
                  ) : (
                    <div className="space-y-2 rounded-md bg-white px-3 py-3 text-[13px]">
                      <p className="font-medium">Confirm enrolment</p>
                      <ul className="space-y-1 text-[var(--issm-muted)]">
                        <li>Student: {detail.studentName}</li>
                        <li>Campus: {detail.campusName || "—"}</li>
                        <li>Programme: {detail.programmeName || "—"}</li>
                        <li>Awarding university: {universityLabel}</li>
                        <li>
                          Batch:{" "}
                          {detail.allocation.batches.find((batch) => batch.id === batchId)?.label ||
                            "—"}
                        </li>
                        <li>
                          Semester:{" "}
                          {semesterOptions.find((semester) => semester.id === semesterId)?.label ||
                            "—"}
                        </li>
                        <li>
                          Section:{" "}
                          {sectionOptions.find((section) => section.id === sectionId)?.label || "—"}
                        </li>
                      </ul>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          type="button"
                          className="cursor-pointer"
                          loading={pending}
                          loadingLabel="Confirm Enrol & Activate"
                          onClick={activate}
                        >
                          Confirm Enrol & Activate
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
                <AcademicIconLink
                  href={`/academics/admin/students/${detail.studentProfileId}`}
                  label="View student"
                  icon="view"
                  data-action="VIEW"
                  data-record-id={detail.studentProfileId}
                />
              ) : null}
            </div>
          ) : null}
        </AcademicsLargeModal>
      )}
      </AcademicsDeskPageChrome>
  );
}
