"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { AcademicIconAction } from "@/components/academic/academic-icon-action";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import {
  FacultyProfileActionModal,
  StudentAcademicActionModal,
  StudentProfileActionModal,
} from "@/components/academic/people-action-modals";
import { FacultyAssignmentsEditorModal } from "@/components/academic/faculty-assignments-editor-modal";
import {
  StudentEditDialog,
  type StudentEditorTab,
} from "@/components/academic/student-edit-workspace";
import {
  AcademicsDeskFilterBar,
  AcademicsDeskInlineField,
  academicsDeskSelectClass,
} from "@/components/academics/desk/academics-desk-filter-bar";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsOperationProgress } from "@/components/academics/desk/academics-operation-progress";
import { type AcademicsDeskSubnavItem } from "@/components/academics/desk/academics-desk-subnav";
import { PeopleDeskDataTable } from "@/components/academics/desk/people-desk-data-table";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import { ConfirmSubmitButton } from "@/components/feedback/confirm-submit-button";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { FacultyForm, StudentForm } from "@/components/people/people-forms";
import {
  parseAcademicStaffView,
  type AcademicStaffDirectoryCounts,
  type AcademicStaffView,
} from "@/lib/academics/academic-staff-directory";
import { Button } from "@/components/ui/button";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  parseCampusIdFromSoftDeskAuthKey,
  softReplaceUrl,
  subscribeSoftDeskCacheClear,
  withSoftDeskAuthCampus,
} from "@/lib/academics/soft-desk-page-cache";
import {
  isSoftDeskCacheWithinAuthContract,
  markSoftDeskAuthRevoked,
  markSoftDeskAuthVerified,
  validateSoftDeskAuthScope,
} from "@/lib/academics/soft-desk-auth-revalidator";
import {
  createFacultyAction,
  setFacultyStatusAction,
  updateFacultyAction,
} from "@/server/actions/faculty";
import {
  createStudentAction,
  setStudentStatusAction,
  updateStudentAction,
  type PeopleActionResult,
} from "@/server/actions/students";
import {
  FACULTY_STATUSES,
  STUDENT_STATUS_LABELS,
  STUDENT_STATUSES,
  type StudentStatus,
} from "@/types/people";


type Kind = "students" | "faculty";
type Row = Record<string, unknown>;

export function PeopleWorkspace({
  kind,
  rows: initialRows,
  total: initialTotal,
  page: initialPage,
  pageSize: initialPageSize,
  search: initialSearch,
  status: initialStatus,
  staffView: initialStaffView = "all",
  staffCounts: initialStaffCounts,
  configured,
  loadError: initialLoadError,
  listWarning: initialListWarning,
  deskAuthKey = "session",
}: {
  kind: Kind;
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  staffView?: AcademicStaffView;
  staffCounts?: AcademicStaffDirectoryCounts;
  configured: boolean;
  loadError?: string;
  listWarning?: string;
  /** Server-stamped SoftDesk identity (user/campus/role/module/dataClass). */
  deskAuthKey?: string;
}) {
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editing, setEditing] = useState<Row | null>(null);
  const [editInitialTab, setEditInitialTab] = useState<StudentEditorTab>("basic");
  const [rows, setRows] = useState(initialRows);
  const [total, setTotal] = useState(initialTotal);
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [search, setSearch] = useState(initialSearch);
  const [status, setStatus] = useState(initialStatus);
  const [staffView, setStaffView] = useState<AcademicStaffView>(parseAcademicStaffView(initialStaffView));
  const [staffCounts, setStaffCounts] = useState<AcademicStaffDirectoryCounts>(
    initialStaffCounts ?? {
      allStaff: initialTotal,
      teachingFaculty: initialTotal,
      leadershipAndCoordinators: 0,
    },
  );
  const [loadError, setLoadError] = useState(initialLoadError);
  const [listWarning, setListWarning] = useState(initialListWarning);
  const [totalExact, setTotalExact] = useState(!initialListWarning);
  const [jsonPending, setJsonPending] = useState(false);
  const fetchGenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const countAbortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const clearedCountBackoffRef = useRef(false);
  /** Last row id by page for sequential keyset Next/Previous (students only). */
  const pageBoundaryByPageRef = useRef<Map<number, string>>(new Map());
  const router = useRouter();
  const routerRef = useRef(router);
  const [effectiveAuthKey, setEffectiveAuthKey] = useState(deskAuthKey);
  const [syncedDeskAuthKey, setSyncedDeskAuthKey] = useState(deskAuthKey);
  if (deskAuthKey !== syncedDeskAuthKey) {
    setSyncedDeskAuthKey(deskAuthKey);
    setEffectiveAuthKey(deskAuthKey);
    setJsonPending(false);
  }
  const propAuthKeyRef = useRef(deskAuthKey);
  const activeAuthRef = useRef(effectiveAuthKey);
  const unauthorizedHandlerRef = useRef<(message: string) => void>(() => {});
  const campusSwitchHandlerRef = useRef<(campusId?: string) => void>(() => {});
  const pageCacheRef = useRef(new SoftDeskPageCache<Row>({ ttlMs: 120_000, maxEntries: 32 }));
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    routerRef.current = router;
    propAuthKeyRef.current = deskAuthKey;
    activeAuthRef.current = effectiveAuthKey;
    unauthorizedHandlerRef.current = (message: string) => {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      countAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      pageBoundaryByPageRef.current = new Map();
      markSoftDeskAuthRevoked(effectiveAuthKey);
      setRows([]);
      setTotal(0);
      setJsonPending(false);
      setLoadError(message);
      routerRef.current.refresh();
    };
  }, [router, effectiveAuthKey, deskAuthKey]);
  useEffect(() => {
    const onCampusChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ campusId?: string }>).detail;
      campusSwitchHandlerRef.current(detail?.campusId);
    };
    window.addEventListener("issm:campus-changed", onCampusChanged);
    const unsub = subscribeSoftDeskCacheClear(() => {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      countAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      pageBoundaryByPageRef.current = new Map();
      setJsonPending(false);
    });
    return () => {
      window.removeEventListener("issm:campus-changed", onCampusChanged);
      unsub();
    };
  }, []);
  useEffect(() => {
    if (!configured || !deskAuthKey || deskAuthKey === "session") return;
    const triggerCheck = () => {
      if (document.visibilityState === "hidden") return;
      void validateSoftDeskAuthScope(deskAuthKey, { minIntervalMs: 15_000 }).then((check) => {
        if (!check.ok && activeAuthRef.current === deskAuthKey) {
          unauthorizedHandlerRef.current(check.message);
        }
      });
    };
    window.addEventListener("focus", triggerCheck);
    document.addEventListener("visibilitychange", triggerCheck);
    return () => {
      window.removeEventListener("focus", triggerCheck);
      document.removeEventListener("visibilitychange", triggerCheck);
    };
  }, [configured, deskAuthKey]);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const [serverSnap, setServerSnap] = useState({
    rows: initialRows,
    total: initialTotal,
    page: initialPage,
    pageSize: initialPageSize,
    search: initialSearch,
    status: initialStatus,
    staffView: initialStaffView,
    staffCounts: initialStaffCounts,
    loadError: initialLoadError,
    listWarning: initialListWarning,
  });
  // Sync from RSC props during render when the server snapshot changes (hard navigation).
  if (
    initialRows !== serverSnap.rows ||
    initialTotal !== serverSnap.total ||
    initialPage !== serverSnap.page ||
    initialPageSize !== serverSnap.pageSize ||
    initialSearch !== serverSnap.search ||
    initialStatus !== serverSnap.status ||
    initialStaffView !== serverSnap.staffView ||
    initialStaffCounts !== serverSnap.staffCounts ||
    initialLoadError !== serverSnap.loadError ||
    initialListWarning !== serverSnap.listWarning
  ) {
    setServerSnap({
      rows: initialRows,
      total: initialTotal,
      page: initialPage,
      pageSize: initialPageSize,
      search: initialSearch,
      status: initialStatus,
      staffView: initialStaffView,
      staffCounts: initialStaffCounts,
      loadError: initialLoadError,
      listWarning: initialListWarning,
    });
    setRows(initialRows);
    setTotal(initialTotal);
    setPage(initialPage);
    setPageSize(initialPageSize);
    setSearch(initialSearch);
    setStatus(initialStatus);
    setStaffView(parseAcademicStaffView(initialStaffView));
    if (initialStaffCounts) {
      setStaffCounts(initialStaffCounts);
    }
    setLoadError(initialLoadError);
    setListWarning(initialListWarning);
    setTotalExact(!initialListWarning);
    setJsonPending(false);
    // Boundary cursors are rebuilt on the next soft page fetch (avoid ref writes during render).
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(activeAuthRef.current);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      countAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      pageBoundaryByPageRef.current = new Map();
    }
    hydratedSnapRef.current = serverSnap;
    if (!configured || serverSnap.loadError || activeAuthRef.current !== deskAuthKey) return;
    markSoftDeskAuthVerified(deskAuthKey);

    const activeView = parseAcademicStaffView(serverSnap.staffView);
    const resource = kind === "students" ? "academics-students" : "academics-faculty";
    const normSearch = serverSnap.search.trim();
    const initialKey = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource },
      kind === "students"
        ? {
            page: serverSnap.page,
            pageSize: serverSnap.pageSize,
            search: normSearch,
            status: serverSnap.status,
          }
        : {
            page: serverSnap.page,
            pageSize: serverSnap.pageSize,
            search: normSearch,
            status: serverSnap.status,
            view: activeView,
          },
    );
    const lastId =
      kind === "students" && serverSnap.rows.length > 0
        ? String(serverSnap.rows[serverSnap.rows.length - 1]?.id ?? "")
        : "";
    if (lastId) {
      pageBoundaryByPageRef.current.set(serverSnap.page, lastId);
    }
    cache.set(initialKey, {
      rows: serverSnap.rows,
      total: serverSnap.total,
      totalExact: !serverSnap.listWarning,
      pageBoundaryId: lastId || null,
    });

    if (serverSnap.total <= serverSnap.page * serverSnap.pageSize) return;
    const nextPage = serverSnap.page + 1;
    const nextKey = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource },
      kind === "students"
        ? {
            page: nextPage,
            pageSize: serverSnap.pageSize,
            search: normSearch,
            status: serverSnap.status,
          }
        : {
            page: nextPage,
            pageSize: serverSnap.pageSize,
            search: normSearch,
            status: serverSnap.status,
            view: activeView,
          },
    );
    if (cache.get(nextKey) || cache.isInflight(nextKey)) return;

    const timer = window.setTimeout(() => {
      if (cache.get(nextKey) || cache.isInflight(nextKey)) return;
      prefetchAbortRef.current?.abort();
      const abort = new AbortController();
      prefetchAbortRef.current = abort;
      if (kind === "students") {
        const priorBoundary = pageBoundaryByPageRef.current.get(serverSnap.page);
        const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(deskAuthKey);
        void cache.load(nextKey, async () => {
          const res = await fetch("/api/academics/admin/students/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              page: nextPage,
              pageSize: serverSnap.pageSize,
              search: normSearch,
              status: serverSnap.status,
              includeCount: false,
              knownTotal: serverSnap.total,
              knownTotalExact: !serverSnap.listWarning,
              pageBoundaryAfterId: priorBoundary ?? null,
              pageBoundaryPage: priorBoundary ? nextPage : undefined,
              expectedCampusId,
            }),
            signal: abort.signal,
            cache: "no-store",
          });
          const json = (await res.json()) as PageJson;
          if (res.status === 401 || res.status === 403) {
            if (activeAuthRef.current === deskAuthKey) {
              unauthorizedHandlerRef.current(
                json.message || "Your campus access has changed. Refreshing workspace.",
              );
            }
            return null;
          }
          if (!res.ok || !json.ok) return null;
          markSoftDeskAuthVerified(deskAuthKey);
          const nextRows = json.rows ?? [];
          const boundary =
            typeof json.pageBoundaryId === "string" && json.pageBoundaryId
              ? json.pageBoundaryId
              : nextRows.length > 0
                ? String(nextRows[nextRows.length - 1]?.id ?? "")
                : "";
          if (boundary) pageBoundaryByPageRef.current.set(nextPage, boundary);
          return {
            rows: nextRows,
            total: Number(json.total ?? serverSnap.total),
            totalExact: !serverSnap.listWarning,
            pageBoundaryId: boundary || null,
          };
        });
      } else {
        const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(deskAuthKey);
        void cache.load(nextKey, async () => {
          const res = await fetch("/api/academics/admin/faculty/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              page: nextPage,
              pageSize: serverSnap.pageSize,
              search: normSearch,
              status: serverSnap.status,
              view: activeView,
              expectedCampusId,
            }),
            signal: abort.signal,
            cache: "no-store",
          });
          const json = (await res.json()) as { ok?: boolean; message?: string; rows?: Row[]; total?: number };
          if (res.status === 401 || res.status === 403) {
            if (activeAuthRef.current === deskAuthKey) {
              unauthorizedHandlerRef.current(
                json.message || "Your campus access has changed. Refreshing workspace.",
              );
            }
            return null;
          }
          if (!res.ok || json.ok === false) return null;
          markSoftDeskAuthVerified(deskAuthKey);
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        });
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [configured, deskAuthKey, kind, serverSnap]);
  const selectionScope = `${kind}|${staffView}|${page}|${search}|${status}`;
  const [selection, setSelection] = useState<{ scope: string; ids: string[] }>({
    scope: selectionScope,
    ids: [],
  });
  const selected = selection.scope === selectionScope ? selection.ids : [];
  const [confirmDelete, setConfirmDelete] = useState<Row | null>(null);
  const [editAssignmentsTarget, setEditAssignmentsTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [academicId, setAcademicId] = useState<string | null>(null);
  const [createdStudent, setCreatedStudent] = useState<{
    id: string;
    name: string;
    registerNumber: string;
  } | null>(null);
  const [bulkPending, startBulk] = useTransition();
  const [inviteConfirmIds, setInviteConfirmIds] = useState<string[] | null>(null);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [inviteSummary, setInviteSummary] = useState<{
    requested: number;
    sent: number;
    alreadyActivated: number;
    cooldown: number;
    ineligible: number;
    failed: number;
    results: Array<{
      studentProfileId: string;
      registerNumber: string;
      fullName: string;
      officialEmail: string;
      status: string;
      message: string;
    }>;
  } | null>(null);
  const [activatingPlacementsId, setActivatingPlacementsId] = useState<string | null>(null);
  const [workspaceNotice, setWorkspaceNotice] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const { ask, report } = useGuardedMutation();
  const base = kind === "students" ? "/academics/admin/students" : "/academics/admin/faculty";
  const title = kind === "students" ? "Student Desk" : "Academic Staff & Faculty Desk";
  const statuses = kind === "students" ? STUDENT_STATUSES : FACULTY_STATUSES;
  const rowIds = useMemo(
    () =>
      rows
        .filter((row) => kind === "students" || row.has_teaching_profile !== false)
        .map((row) => String(row.id)),
    [kind, rows],
  );
  const allSelected = rowIds.length > 0 && rowIds.every((id) => selected.includes(id));
  const countsUnavailable = Boolean(listWarning);
  const kpiItems = useMemo(() => {
    if (kind === "students") {
      return [
        {
          key: "TOTAL",
          label: "Total Students",
          value: total,
          hint: countsUnavailable ? "Provisional until exact count succeeds" : "Current filter total",
          active: status === "ALL",
        },
        {
          key: "ACTIVE",
          label: "Active",
          value: status === "ACTIVE" ? total : status === "ALL" || status === "INACTIVE" ? null : total,
          hint: status === "ACTIVE" ? "Active students in view" : "Select Active status to count",
          active: status === "ACTIVE",
        },
        {
          key: "INACTIVE",
          label: "Inactive",
          value: status === "INACTIVE" ? total : null,
          hint: status === "INACTIVE" ? "Inactive students in view" : "Select Inactive status to count",
          active: status === "INACTIVE",
        },
      ];
    }
    return [
      {
        key: "ALL_STAFF",
        label: "All Academic Staff",
        value: staffCounts.allStaff,
        hint: "Deduplicated staff on selected campus",
        active: staffView === "all",
      },
      {
        key: "TEACHING_FACULTY",
        label: "Teaching Faculty",
        value: staffCounts.teachingFaculty,
        hint: "Eligible for subject & timetable allocation",
        active: staffView === "teaching",
      },
      {
        key: "LEADERSHIP_COORDINATORS",
        label: "Leadership & Coordinators",
        value: staffCounts.leadershipAndCoordinators,
        hint: "Academic Heads & Academic Coordinators",
        active: staffView === "leadership",
      },
    ];
  }, [kind, total, status, countsUnavailable, staffCounts, staffView]);

  function openCreate() {
    setEditing(null);
    setMode("create");
  }

  const deskSubnavItems: AcademicsDeskSubnavItem[] =
    kind === "students"
      ? [
          {
            kind: "action",
            label: "Add Student",
            show: configured,
            onClick: openCreate,
          },
          {
            kind: "link",
            href: "/academics/admin/students",
            label: "List Students",
            exact: true,
          },
          {
            kind: "link",
            href: "/academics/admin/students/handover",
            label: "Confirmed Admissions Intake",
          },
          {
            kind: "link",
            href: "/academics/admin/students/transfers",
            label: "Campus Transfers",
          },
          {
            kind: "link",
            href: "/academics/admin/students/import",
            label: "Import Students",
          },
        ]
      : [
          {
            kind: "link",
            href: "/academics/admin/faculty",
            label: "Academic Staff Directory",
            exact: true,
          },
          {
            kind: "link",
            href: "/academics/admin/faculty/import",
            label: "Import Faculty",
          },
          {
            kind: "link",
            href: "/academics/admin/mappings",
            label: "Teaching Assignments",
          },
          {
            kind: "link",
            href: "/academics/admin/scopes",
            label: "Staff Invitations",
          },
        ];

  function hrefFor(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: string;
    view?: AcademicStaffView;
  }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(next.pageSize ?? pageSize));
    if ((next.search ?? search).trim()) {
      params.set("search", (next.search ?? search).trim());
    }
    const nextStatus = next.status ?? status;
    if (nextStatus !== "ACTIVE") {
      params.set("status", nextStatus);
    }
    if (kind === "faculty") {
      const nextView = next.view ?? staffView;
      if (nextView !== "all") {
        params.set("view", nextView);
      }
    }
    return `${base}?${params.toString()}`;
  }

  type PageJson = {
    ok: boolean;
    message?: string;
    rows?: Row[];
    total?: number;
    countIncomplete?: boolean;
    countErrorMessage?: string | null;
    totalExact?: boolean;
    pageBoundaryId?: string | null;
  };

  function studentsCacheAuth(authOverride?: string) {
    return { authKey: authOverride ?? effectiveAuthKey, resource: "academics-students" };
  }

  function applyStudentPage(
    nextPage: number,
    nextSize: number,
    nextSearch: string,
    nextStatus: string,
    nextRows: Row[],
    nextTotal: number,
    exact: boolean,
    boundary: string,
    warning?: string,
  ) {
    setLoadError(undefined);
    setRows(nextRows);
    setPage(nextPage);
    setPageSize(nextSize);
    setSearch(nextSearch);
    setStatus(nextStatus);
    if (boundary) pageBoundaryByPageRef.current.set(nextPage, boundary);
    setTotal(nextTotal);
    setTotalExact(exact);
    setListWarning(warning);
  }

  function prefetchStudentsPage(next: {
    page: number;
    pageSize: number;
    search: string;
    status: string;
    knownTotal?: number;
    knownTotalExact?: boolean;
  }) {
    if (next.page < 2) return;
    if (typeof next.knownTotal === "number" && next.knownTotal >= 0 && (next.page - 1) * next.pageSize >= next.knownTotal) {
      return;
    }
    const key = buildSoftDeskPageKey(studentsCacheAuth(), {
      page: next.page,
      pageSize: next.pageSize,
      search: next.search,
      status: next.status,
    });
    if (pageCacheRef.current.get(key) || pageCacheRef.current.isInflight(key)) return;
    prefetchAbortRef.current?.abort();
    const abort = new AbortController();
    prefetchAbortRef.current = abort;
    const priorBoundary = pageBoundaryByPageRef.current.get(next.page - 1);
    const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(deskAuthKey);
    void pageCacheRef.current.load(key, async () => {
      const res = await fetch("/api/academics/admin/students/page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          page: next.page,
          pageSize: next.pageSize,
          search: next.search,
          status: next.status,
          includeCount: false,
          knownTotal: next.knownTotal,
          knownTotalExact: next.knownTotalExact,
          pageBoundaryAfterId: priorBoundary ?? null,
          pageBoundaryPage: priorBoundary ? next.page : undefined,
          expectedCampusId,
        }),
        signal: abort.signal,
        cache: "no-store",
      });
      const json = (await res.json()) as PageJson;
      if (res.status === 401 || res.status === 403) {
        if (activeAuthRef.current === deskAuthKey) {
          unauthorizedHandlerRef.current(
            json.message || "Your campus access has changed. Refreshing workspace.",
          );
        }
        return null;
      }
      if (!res.ok || !json.ok) return null;
      const nextRows = json.rows ?? [];
      const boundary =
        typeof json.pageBoundaryId === "string" && json.pageBoundaryId
          ? json.pageBoundaryId
          : nextRows.length > 0
            ? String(nextRows[nextRows.length - 1]?.id ?? "")
            : "";
      if (boundary) pageBoundaryByPageRef.current.set(next.page, boundary);
      return {
        rows: nextRows,
        total: Number(json.total ?? next.knownTotal ?? 0),
        totalExact: Boolean(next.knownTotalExact),
        pageBoundaryId: boundary || null,
      };
    });
  }

  async function loadStudentsJson(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: string;
    authOverride?: string;
    campusSwitch?: boolean;
    forceRefresh?: boolean;
  }) {
    const useAuthKey = next.authOverride ?? effectiveAuthKey;
    const nextPage = next.page ?? page;
    const nextSize = next.pageSize ?? pageSize;
    const nextSearch = (next.search ?? search).trim();
    const nextStatus = next.status ?? status;
    const filtersChanged =
      Boolean(next.forceRefresh) ||
      Boolean(next.campusSwitch) ||
      nextSearch !== search ||
      nextStatus !== status ||
      nextSize !== pageSize;
    const reuseExactTotal = !filtersChanged && totalExact && total >= 0;
    if (filtersChanged) {
      pageBoundaryByPageRef.current = new Map();
    }
    if (next.forceRefresh) {
      pageCacheRef.current.clear();
    }
    softReplaceUrl(
      hrefFor({
        page: nextPage,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
      }),
    );

    const cacheKey = buildSoftDeskPageKey(studentsCacheAuth(useAuthKey), {
      page: nextPage,
      pageSize: nextSize,
      search: nextSearch,
      status: nextStatus,
    });
    const cached =
      next.campusSwitch || isSoftDeskCacheWithinAuthContract(useAuthKey)
        ? pageCacheRef.current.get(cacheKey)
        : null;
    if (cached) {
      setJsonPending(false);
      applyStudentPage(
        nextPage,
        nextSize,
        nextSearch,
        nextStatus,
        cached.rows,
        reuseExactTotal ? total : cached.total,
        reuseExactTotal || Boolean(cached.totalExact),
        cached.pageBoundaryId ?? "",
        reuseExactTotal ? undefined : cached.totalExact ? undefined : listWarning,
      );
      prefetchStudentsPage({
        page: nextPage + 1,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
        knownTotal: reuseExactTotal ? total : cached.total,
        knownTotalExact: reuseExactTotal || Boolean(cached.totalExact),
      });
      // Background revalidation only — list JSON already re-auths. Keep force for campusSwitch.
      void validateSoftDeskAuthScope(useAuthKey, {
        force: Boolean(next.campusSwitch),
        minIntervalMs: 30_000,
      }).then((check) => {
        if (!check.ok && activeAuthRef.current === useAuthKey) {
          unauthorizedHandlerRef.current(check.message);
        }
      });
      return;
    }

    abortRef.current?.abort();
    countAbortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);
    const resetCountBackoff = !clearedCountBackoffRef.current;
    if (resetCountBackoff) clearedCountBackoffRef.current = true;

    const priorBoundary =
      nextPage > 1 ? pageBoundaryByPageRef.current.get(nextPage - 1) : undefined;
    let nearestBoundaryAfterId: string | null = null;
    let nearestBoundarySkipped: number | undefined;
    if (nextPage > 1 && !priorBoundary) {
      let bestPage = 0;
      for (const [p, id] of pageBoundaryByPageRef.current.entries()) {
        if (p < nextPage - 1 && p > bestPage && id) {
          bestPage = p;
          nearestBoundaryAfterId = id;
        }
      }
      if (bestPage > 0 && nearestBoundaryAfterId) {
        nearestBoundarySkipped = bestPage * nextSize;
      }
    }
    const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(useAuthKey);

    try {
      const entry = await pageCacheRef.current.load(cacheKey, async () => {
        const res = await fetch("/api/academics/admin/students/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            page: nextPage,
            pageSize: nextSize,
            search: nextSearch,
            status: nextStatus,
            includeCount: Boolean(next.campusSwitch),
            knownTotal: reuseExactTotal ? total : undefined,
            knownTotalExact: reuseExactTotal,
            pageBoundaryAfterId: priorBoundary ?? null,
            pageBoundaryPage: priorBoundary ? nextPage : undefined,
            nearestBoundaryAfterId,
            nearestBoundarySkipped,
            resetCountBackoff,
            expectedCampusId,
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as PageJson;
        if (res.status === 401 || res.status === 403) {
          if (activeAuthRef.current === useAuthKey) {
            unauthorizedHandlerRef.current(
              json.message || "Your campus access has changed. Refreshing workspace.",
            );
          }
          return null;
        }
        if (!res.ok || !json.ok) {
          throw new Error(json.message || "Students could not be loaded.");
        }
        markSoftDeskAuthVerified(deskAuthKey);
        const nextRows = json.rows ?? [];
        const boundary =
          typeof json.pageBoundaryId === "string" && json.pageBoundaryId
            ? json.pageBoundaryId
            : nextRows.length > 0
              ? String(nextRows[nextRows.length - 1]?.id ?? "")
              : "";
        return {
          rows: nextRows,
          total: Number(json.total ?? (reuseExactTotal ? total : 0)),
          totalExact: reuseExactTotal,
          pageBoundaryId: boundary || null,
        };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
      applyStudentPage(
        nextPage,
        nextSize,
        nextSearch,
        nextStatus,
        entry.rows,
        reuseExactTotal ? total : entry.total,
        reuseExactTotal,
        entry.pageBoundaryId ?? "",
        reuseExactTotal ? undefined : filtersChanged ? "Exact total loading…" : listWarning,
      );
      prefetchStudentsPage({
        page: nextPage + 1,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
        knownTotal: reuseExactTotal ? total : entry.total,
        knownTotalExact: reuseExactTotal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      setLoadError(error instanceof Error ? error.message : "Students could not be loaded.");
      return;
    } finally {
      if (gen === fetchGenRef.current) setJsonPending(false);
    }

    // Recount only when filters/search change — not on ordinary Next/Previous.
    if (!filtersChanged || gen !== fetchGenRef.current) return;
    const countAbort = new AbortController();
    countAbortRef.current = countAbort;
    try {
      const countRes = await fetch("/api/academics/admin/students/page", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          page: nextPage,
          pageSize: nextSize,
          search: nextSearch,
          status: nextStatus,
          includeCount: true,
          expectedCampusId,
        }),
        signal: countAbort.signal,
      });
      const countJson = (await countRes.json()) as PageJson;
      if (countRes.status === 401 || countRes.status === 403) {
        if (activeAuthRef.current === deskAuthKey) {
          unauthorizedHandlerRef.current(
            countJson.message || "Your campus access has changed. Refreshing workspace.",
          );
        }
        return;
      }
      if (gen !== fetchGenRef.current || countAbort.signal.aborted) return;
      if (!countRes.ok || !countJson.ok) return;
      setRows(countJson.rows ?? []);
      setTotal(Number(countJson.total ?? 0));
      const exact = countJson.totalExact === true || countJson.countIncomplete === false;
      setTotalExact(exact);
      setListWarning(
        exact
          ? undefined
          : countJson.countErrorMessage ||
              "Exact student total is provisional until count succeeds.",
      );
      pageCacheRef.current.set(cacheKey, {
        rows: countJson.rows ?? [],
        total: Number(countJson.total ?? 0),
        totalExact: exact,
        pageBoundaryId: pageBoundaryByPageRef.current.get(nextPage) ?? null,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }

  const staffCountsByCacheKeyRef = useRef<Map<string, AcademicStaffDirectoryCounts>>(new Map());

  async function loadFacultyJson(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: string;
    view?: AcademicStaffView;
    authOverride?: string;
    campusSwitch?: boolean;
    forceRefresh?: boolean;
  }) {
    if (next.forceRefresh) {
      pageCacheRef.current.clear();
      staffCountsByCacheKeyRef.current.clear();
    }
    const useAuthKey = next.authOverride ?? effectiveAuthKey;
    const nextPage = next.page ?? page;
    const nextSize = next.pageSize ?? pageSize;
    const nextSearch = (next.search ?? search).trim();
    const nextStatus = next.status ?? status;
    const nextView = parseAcademicStaffView(next.view ?? staffView);
    softReplaceUrl(
      hrefFor({
        page: nextPage,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
        view: nextView,
      }),
    );

    const auth = { authKey: useAuthKey, resource: "academics-faculty" };
    const cacheKey = buildSoftDeskPageKey(auth, {
      page: nextPage,
      pageSize: nextSize,
      search: nextSearch,
      status: nextStatus,
      view: nextView,
    });
    const cached =
      next.campusSwitch || isSoftDeskCacheWithinAuthContract(useAuthKey)
        ? pageCacheRef.current.get(cacheKey)
        : null;
    const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(useAuthKey);
    if (cached && (!next.campusSwitch || staffCountsByCacheKeyRef.current.has(cacheKey))) {
      const cachedCounts = staffCountsByCacheKeyRef.current.get(cacheKey);
      setJsonPending(false);
      setLoadError(undefined);
      setRows(cached.rows);
      setTotal(cached.total);
      if (cachedCounts) setStaffCounts(cachedCounts);
      setTotalExact(true);
      setListWarning(undefined);
      setPage(nextPage);
      setPageSize(nextSize);
      setSearch(nextSearch);
      setStatus(nextStatus);
      setStaffView(nextView);
      const nextKey = buildSoftDeskPageKey(auth, {
        page: nextPage + 1,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
        view: nextView,
      });
      if (
        nextPage * nextSize < cached.total &&
        !pageCacheRef.current.get(nextKey) &&
        !pageCacheRef.current.isInflight(nextKey)
      ) {
        void pageCacheRef.current.load(nextKey, async () => {
          const res = await fetch("/api/academics/admin/faculty/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              page: nextPage + 1,
              pageSize: nextSize,
              search: nextSearch,
              status: nextStatus,
              view: nextView,
              expectedCampusId,
            }),
            cache: "no-store",
          });
          const json = (await res.json()) as {
            ok?: boolean;
            message?: string;
            rows?: Row[];
            total?: number;
            counts?: AcademicStaffDirectoryCounts;
          };
          if (res.status === 401 || res.status === 403) {
            if (activeAuthRef.current === useAuthKey) {
              unauthorizedHandlerRef.current(
                json.message || "Your campus access has changed. Refreshing workspace.",
              );
            }
            return null;
          }
          if (!res.ok || json.ok === false) return null;
          markSoftDeskAuthVerified(useAuthKey);
          if (json.counts) staffCountsByCacheKeyRef.current.set(nextKey, json.counts);
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        });
      }
      void validateSoftDeskAuthScope(useAuthKey, {
        force: Boolean(next.campusSwitch),
        minIntervalMs: 30_000,
      }).then((check) => {
        if (!check.ok && activeAuthRef.current === useAuthKey) {
          unauthorizedHandlerRef.current(check.message);
        }
      });
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);

    try {
      let latestCounts: AcademicStaffDirectoryCounts | undefined;
      const entry = await pageCacheRef.current.load(cacheKey, async () => {
        const res = await fetch("/api/academics/admin/faculty/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            page: nextPage,
            pageSize: nextSize,
            search: nextSearch,
            status: nextStatus,
            view: nextView,
            expectedCampusId,
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok: boolean;
          message?: string;
          rows?: Row[];
          total?: number;
          counts?: AcademicStaffDirectoryCounts;
        };
        if (res.status === 401 || res.status === 403) {
          if (activeAuthRef.current === useAuthKey) {
            unauthorizedHandlerRef.current(
              json.message || "Your campus access has changed. Refreshing workspace.",
            );
          }
          return null;
        }
        if (!res.ok || !json.ok) {
          throw new Error(json.message || "Faculty could not be loaded.");
        }
        markSoftDeskAuthVerified(useAuthKey);
        if (json.counts) {
          latestCounts = json.counts;
          staffCountsByCacheKeyRef.current.set(cacheKey, json.counts);
        }
        return {
          rows: json.rows ?? [],
          total: Number(json.total ?? 0),
          totalExact: true,
        };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
      setLoadError(undefined);
      setRows(entry.rows);
      setTotal(entry.total);
      const resolvedCounts = latestCounts ?? staffCountsByCacheKeyRef.current.get(cacheKey);
      if (resolvedCounts) setStaffCounts(resolvedCounts);
      setTotalExact(true);
      setListWarning(undefined);
      setPage(nextPage);
      setPageSize(nextSize);
      setSearch(nextSearch);
      setStatus(nextStatus);
      setStaffView(nextView);
      const nextKey = buildSoftDeskPageKey(auth, {
        page: nextPage + 1,
        pageSize: nextSize,
        search: nextSearch,
        status: nextStatus,
        view: nextView,
      });
      if (
        nextPage * nextSize < entry.total &&
        !pageCacheRef.current.get(nextKey) &&
        !pageCacheRef.current.isInflight(nextKey)
      ) {
        void pageCacheRef.current.load(nextKey, async () => {
          const res = await fetch("/api/academics/admin/faculty/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              page: nextPage + 1,
              pageSize: nextSize,
              search: nextSearch,
              status: nextStatus,
              view: nextView,
              expectedCampusId,
            }),
            cache: "no-store",
          });
          const json = (await res.json()) as {
            ok?: boolean;
            message?: string;
            rows?: Row[];
            total?: number;
            counts?: AcademicStaffDirectoryCounts;
          };
          if (res.status === 401 || res.status === 403) {
            if (activeAuthRef.current === useAuthKey) {
              unauthorizedHandlerRef.current(
                json.message || "Your campus access has changed. Refreshing workspace.",
              );
            }
            return null;
          }
          if (!res.ok || json.ok === false) return null;
          markSoftDeskAuthVerified(useAuthKey);
          if (json.counts) staffCountsByCacheKeyRef.current.set(nextKey, json.counts);
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      setLoadError(error instanceof Error ? error.message : "Faculty could not be loaded.");
    } finally {
      if (gen === fetchGenRef.current) setJsonPending(false);
    }
  }

  useEffect(() => {
    campusSwitchHandlerRef.current = (campusId?: string) => {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      countAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
      pageBoundaryByPageRef.current = new Map();
      const baseAuth = propAuthKeyRef.current;
      const nextAuthKey = withSoftDeskAuthCampus(baseAuth, campusId ?? "ALL");
      pageCacheRef.current.bindAuthKey(nextAuthKey);
      activeAuthRef.current = nextAuthKey;
      setEffectiveAuthKey(nextAuthKey);
      if (kind === "students") {
        void loadStudentsJson({ page: 1, authOverride: nextAuthKey, campusSwitch: true });
      } else {
        void loadFacultyJson({ page: 1, authOverride: nextAuthKey, campusSwitch: true });
      }
    };
  });

  function navigateList(next: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: string;
    view?: AcademicStaffView;
  }) {
    if (kind === "students") {
      void loadStudentsJson(next);
      return;
    }
    void loadFacultyJson(next);
  }

  function setSelectedIds(ids: string[]) {
    setSelection({ scope: selectionScope, ids });
  }

  function toggleAll(checked: boolean) {
    setSelectedIds(checked ? rowIds : []);
  }

  function toggleOne(id: string, checked: boolean) {
    setSelectedIds(checked ? [...new Set([...selected, id])] : selected.filter((item) => item !== id));
  }

  async function runBulkStatus(nextStatus: "ACTIVE" | "INACTIVE") {
    if (selected.length === 0 || bulkPending) return;
    const accepted = await ask("UPDATE", {
      title: nextStatus === "ACTIVE" ? "Activate selected records?" : "Deactivate selected records?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
    const statusAction = kind === "students" ? setStudentStatusAction : setFacultyStatusAction;
    startBulk(async () => {
      let failed = 0;
      try {
        for (const id of selected) {
          const formData = new FormData();
          formData.set("id", id);
          formData.set("status", nextStatus);
          const result = await statusAction(formData);
          if (!result.ok) failed += 1;
        }
      } catch {
        report(null, { error: "Unable to update the selected records. Please try again." });
        return;
      }
      const partial = failed > 0 && failed < selected.length;
      report(
        {
          ok: failed === 0,
          message: failed
            ? `${failed} of ${selected.length} records could not be updated.`
            : "Changes saved successfully.",
        },
        { partial, error: "Unable to update the selected records. Please try again." },
      );
      setSelectedIds([]);
      refreshCurrentList();
    });
  }

  function refreshCurrentList() {
    pageCacheRef.current.clear();
    if (kind === "students") {
      void loadStudentsJson({ page, pageSize, search, status, forceRefresh: true });
    } else {
      void loadFacultyJson({ page, pageSize, search, status, view: staffView, forceRefresh: true });
    }
  }

  function closeForm() {
    setMode("list");
    setEditing(null);
    setEditInitialTab("basic");
  }

  return (
    <AcademicsDeskPageChrome
      title={title}
      showBack
      backFallbackHref="/academics/admin"
      subnavItems={deskSubnavItems}
      subnavAriaLabel={kind === "students" ? "Students" : "Faculty"}
    >
      <AcademicsOperationProgress
        active={jsonPending || bulkPending}
        label={jsonPending ? "Loading records…" : "Updating selection…"}
      />
      {!configured ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <p className="font-semibold text-[var(--issm-ink)]">Database is not configured</p>
          <p className="mt-1 text-muted-foreground">
            Connect a development Supabase project before entering{" "}
            {kind === "students" ? "student" : "faculty"} data.
          </p>
        </div>
      ) : null}

      {configured && loadError ? (
        <div className="rounded-md border border-destructive/30 p-4">
          <p className="font-semibold text-destructive">Unable to load records</p>
          <p className="mt-1 text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      <AcademicsDeskFilterBar
        busy={jsonPending}
        onGo={() => navigateList({ page: 1 })}
        fields={
          <AcademicsDeskInlineField label="Status" className="sm:max-w-[16rem]">
            <select
              className={academicsDeskSelectClass}
              value={status}
              disabled={jsonPending}
              onChange={(event) => navigateList({ page: 1, status: event.target.value })}
              aria-label="Status filter"
            >
              {statuses.map((item) => (
                <option key={item} value={item}>
                  {kind === "students"
                    ? STUDENT_STATUS_LABELS[item as StudentStatus]
                    : item === "ACTIVE"
                      ? "Active"
                      : "Inactive"}
                </option>
              ))}
              <option value="ALL">All statuses</option>
            </select>
          </AcademicsDeskInlineField>
        }
      />

      {workspaceNotice ? (
        <div
          role={workspaceNotice.tone === "error" ? "alert" : "status"}
          className={
            workspaceNotice.tone === "error"
              ? "rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive"
              : "rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900"
          }
        >
          {workspaceNotice.text}
        </div>
      ) : null}

      {selected.length > 0 ? (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--issm-brand)]/30 bg-[var(--issm-surface)] px-3 py-2 text-[13px] shadow-lg">
          <p className="font-semibold text-[var(--issm-ink)]">
            {selected.length} selected
            {kind === "students" && selected.length > 50 ? (
              <span className="ml-2 text-[12px] font-normal text-destructive">
                (max 50 per invitation send)
              </span>
            ) : null}
          </p>
          <div className="flex flex-wrap gap-2">
            {kind === "students" ? (
              <Button
                type="button"
                size="compact"
                disabled={bulkPending || inviteSubmitting || selected.length > 50}
                onClick={() => {
                  setWorkspaceNotice(null);
                  setInviteConfirmIds([...selected]);
                }}
                data-action="BULK_SEND_INVITATIONS"
              >
                Send Invitations ({Math.min(selected.length, 50)})
              </Button>
            ) : null}
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={bulkPending}
              onClick={() => runBulkStatus("ACTIVE")}
            >
              Activate
            </Button>
            <Button
              type="button"
              size="compact"
              variant="secondary"
              disabled={bulkPending}
              onClick={() => runBulkStatus("INACTIVE")}
            >
              Deactivate
            </Button>
            <Button type="button" size="compact" variant="ghost" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
          </div>
        </div>
      ) : null}

      <AdmissionsSectionCard
        title={
          kind === "students"
            ? "Students"
            : staffView === "teaching"
              ? "Teaching Faculty"
              : staffView === "leadership"
                ? "Academic Leadership & Coordinators"
                : "All Academic Staff"
        }
        className={jsonPending ? "opacity-60" : undefined}
      >
        <div className="space-y-3">
          {kind === "faculty" ? (
            <div
              role="tablist"
              aria-label="Academic staff directory views"
              className="flex flex-wrap items-center gap-2 border-b border-[var(--issm-line)] pb-2.5"
            >
              {(
                [
                  { id: "all", label: "All Academic Staff", count: staffCounts.allStaff },
                  { id: "teaching", label: "Teaching Faculty", count: staffCounts.teachingFaculty },
                  {
                    id: "leadership",
                    label: "Academic Leadership & Coordinators",
                    count: staffCounts.leadershipAndCoordinators,
                  },
                ] as const
              ).map((tab) => {
                const selectedTab = staffView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selectedTab}
                    disabled={jsonPending}
                    onClick={() => navigateList({ page: 1, view: tab.id })}
                    className={
                      selectedTab
                        ? "inline-flex items-center gap-2 rounded-[2px] border border-[var(--issm-brand)] bg-[var(--issm-brand)] px-3 py-1.5 text-xs font-semibold text-white"
                        : "inline-flex items-center gap-2 rounded-[2px] border border-[var(--issm-line)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--issm-ink)] hover:bg-[var(--issm-surface)]"
                    }
                  >
                    <span>{tab.label}</span>
                    <span
                      className={
                        selectedTab
                          ? "rounded-[2px] bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold text-white"
                          : "rounded-[2px] bg-[var(--issm-surface)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--issm-muted)]"
                      }
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {kind === "students" ? (
            <AcademicsDeskKpiChips
              items={kpiItems}
              unavailable={countsUnavailable}
              ariaLabel={`${kind} summary counts`}
            />
          ) : null}

          {listWarning ? (
            <p className="rounded-md border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {listWarning}
            </p>
          ) : null}

          <PeopleDeskDataTable
            kind={kind}
            rows={rows}
            total={total}
            page={page}
            pageSize={pageSize}
            search={search}
            status={status}
            pending={jsonPending}
            selectedIds={selected}
            allSelected={allSelected}
            onToggleAll={toggleAll}
            onToggleOne={toggleOne}
            onQueryChange={(query) =>
              navigateList({
                page: query.page,
                pageSize: query.pageSize,
                search: query.search,
              })
            }
            onEdit={(row) => {
              setEditing(row);
              setEditInitialTab("basic");
              setMode("edit");
            }}
            onEditAssignments={
              kind === "faculty"
                ? (row) =>
                    setEditAssignmentsTarget({
                      id: String(row.id),
                      name: String(row.full_name ?? "Faculty"),
                    })
                : undefined
            }
            onView={(id) => setViewId(id)}
            onAcademic={kind === "students" ? (id) => setAcademicId(id) : undefined}
            onDocuments={
              kind === "students"
                ? (row) => {
                    setEditing(row);
                    setEditInitialTab("documents");
                    setMode("edit");
                  }
                : undefined
            }
            onSendInvite={
              kind === "students"
                ? (row) => {
                    setWorkspaceNotice(null);
                    setInviteConfirmIds([String(row.id)]);
                  }
                : undefined
            }
            onActivatePlacements={
              kind === "students"
                ? async (row) => {
                    const id = String(row.id);
                    setActivatingPlacementsId(id);
                    setWorkspaceNotice(null);
                    try {
                      const res = await fetch("/api/academics/students/placements-access", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ studentProfileId: id }),
                      });
                      const json = (await res.json().catch(() => null)) as
                        | { message?: string; error?: string }
                        | null;
                      if (!res.ok) {
                        setWorkspaceNotice({
                          tone: "error",
                          text: json?.error || "Placements access could not be activated.",
                        });
                        return;
                      }
                      setRows((prev) =>
                        prev.map((item) =>
                          String(item.id) === id ? { ...item, placements_activated: true } : item,
                        ),
                      );
                      pageCacheRef.current.clear();
                      setWorkspaceNotice({
                        tone: "success",
                        text: json?.message || "Placements access activated.",
                      });
                    } catch {
                      setWorkspaceNotice({
                        tone: "error",
                        text: "Network error while activating Placements access.",
                      });
                    } finally {
                      setActivatingPlacementsId(null);
                    }
                  }
                : undefined
            }
            activatingPlacementsId={activatingPlacementsId}
            onDelete={(row) => setConfirmDelete(row)}
            renderInactiveAction={(row) => (
              <StatusButton
                kind={kind}
                id={String(row.id)}
                current={String(row.status)}
                onDone={refreshCurrentList}
              />
            )}
            toolbarEnd={
              <Button asChild size="compact" variant="outline" className="h-9 rounded-[2px]">
                <Link href={`${base}/import`} prefetch={false}>Import</Link>
              </Button>
            }
          />

          {kind === "students" && listWarning ? (
            <p className="text-sm text-muted-foreground">
              Pagination total is provisional for Next/Previous only — not an exact campus count.
            </p>
          ) : null}
        </div>
      </AdmissionsSectionCard>

      {mode !== "list" && kind === "students" && mode === "edit" && editing?.id ? (
        <StudentEditDialog
          key={`student-edit-${String(editing.id)}-${editInitialTab}`}
          studentId={String(editing.id)}
          initialName={String(editing.full_name ?? "")}
          initialTab={editInitialTab}
          onClose={closeForm}
          onSaved={() => {
            pageCacheRef.current.clear();
            // Nested student edit actions revalidatePath; no extra router.refresh.
          }}
        />
      ) : mode !== "list" ? (
        <PeopleFormDialog
          key={`${mode}-${editing?.id ?? "new"}`}
          kind={kind}
          editing={editing}
          onClose={closeForm}
          onSuccess={(result) => {
            pageCacheRef.current.clear();
            closeForm();
            if (kind === "students" && result.id && !editing) {
              setCreatedStudent({
                id: result.id,
                name: String(result.name ?? "Student"),
                registerNumber: String(result.registerNumber ?? ""),
              });
            }
            // create/update people actions already revalidatePath for list routes.
          }}
        />
      ) : null}

      {createdStudent ? (
        <AcademicDialog
          title="Student created"
          description="Invite the student to complete their own profile and documents after login."
          size="sm"
          onClose={() => setCreatedStudent(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setCreatedStudent(null)}>
                Done
              </Button>
              <Button asChild size="compact" variant="outline">
                <Link href={`/academics/admin/documents?owner=STUDENT:${createdStudent.id}`}>
                  Review Documents
                </Link>
              </Button>
              <Button asChild size="compact">
                <Link href={`/academics/admin/students/${createdStudent.id}/academic`}>
                  Set Academic Placement
                </Link>
              </Button>
            </>
          }
        >
          <p className="text-[13px] text-[var(--issm-ink)]">
            {createdStudent.name}
            {createdStudent.registerNumber ? ` · ${createdStudent.registerNumber}` : ""}
          </p>
          <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
            Preferred workflow: Admin creates / enrols the student → student logs in → completes
            contact details and uploads documents. Admin Add Student remains available for exceptions.
          </p>
        </AcademicDialog>
      ) : null}

      {kind === "students" && inviteConfirmIds ? (
        <AcademicDialog
          title="Confirm Student Invitations"
          description={`Send login activation invitations to ${inviteConfirmIds.length} selected ${inviteConfirmIds.length === 1 ? "student" : "students"}? Invitations are dispatched sequentially respecting cooldown and existing account checks.`}
          size="sm"
          onClose={() => {
            if (!inviteSubmitting) setInviteConfirmIds(null);
          }}
          footer={
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={inviteSubmitting}
                onClick={() => setInviteConfirmIds(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="compact"
                loading={inviteSubmitting}
                onClick={async () => {
                  const ids = inviteConfirmIds;
                  setInviteSubmitting(true);
                  setWorkspaceNotice(null);
                  try {
                    const res = await fetch("/api/academics/students/invitations", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ studentProfileIds: ids }),
                    });
                    const json = (await res.json().catch(() => null)) as
                      | (NonNullable<typeof inviteSummary> & { error?: string })
                      | null;
                    setInviteConfirmIds(null);
                    if (!res.ok || !json) {
                      setWorkspaceNotice({
                        tone: "error",
                        text: json?.error || "Invitations could not be dispatched.",
                      });
                      return;
                    }
                    setInviteSummary(json);
                    setSelectedIds([]);
                    pageCacheRef.current.clear();
                    void loadStudentsJson({ page });
                  } catch {
                    setInviteConfirmIds(null);
                    setWorkspaceNotice({
                      tone: "error",
                      text: "Network error while sending student invitations.",
                    });
                  } finally {
                    setInviteSubmitting(false);
                  }
                }}
              >
                Confirm &amp; Send ({inviteConfirmIds.length})
              </Button>
            </>
          }
        >
          <p className="text-[13px] text-[var(--issm-ink)]">
            Recipient count: <strong>{inviteConfirmIds.length}</strong> (maximum 50 per send).
          </p>
          <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
            Already-activated students and emails inside the 5-minute cooldown window are skipped
            automatically without creating duplicate accounts.
          </p>
        </AcademicDialog>
      ) : null}

      {kind === "students" && inviteSummary ? (
        <AcademicDialog
          title="Student Invitation Results"
          description={`Processed ${inviteSummary.requested} selected ${inviteSummary.requested === 1 ? "student" : "students"}.`}
          size="md"
          onClose={() => setInviteSummary(null)}
          footer={
            <>
              {inviteSummary.failed > 0 ? (
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  onClick={() => {
                    const failedIds = inviteSummary.results
                      .filter((r) => r.status === "FAILED")
                      .map((r) => r.studentProfileId);
                    setInviteSummary(null);
                    if (failedIds.length > 0) setInviteConfirmIds(failedIds);
                  }}
                >
                  Retry Failed ({inviteSummary.failed})
                </Button>
              ) : null}
              <Button type="button" size="compact" onClick={() => setInviteSummary(null)}>
                Close
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div className="flex flex-wrap gap-2 text-[12px]">
              <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                Sent: {inviteSummary.sent}
              </span>
              <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-800">
                Already Activated: {inviteSummary.alreadyActivated}
              </span>
              <span className="rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                Cooldown: {inviteSummary.cooldown}
              </span>
              {inviteSummary.failed > 0 ? (
                <span className="rounded bg-rose-50 px-2 py-0.5 font-medium text-rose-800">
                  Failed: {inviteSummary.failed}
                </span>
              ) : null}
              {inviteSummary.ineligible > 0 ? (
                <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                  Ineligible: {inviteSummary.ineligible}
                </span>
              ) : null}
            </div>
            <ul className="max-h-[240px] space-y-1.5 overflow-y-auto rounded border border-[var(--issm-line)] p-2 text-[12px]">
              {inviteSummary.results.map((r) => (
                <li key={r.studentProfileId} className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-medium text-[var(--issm-ink)]">{r.fullName}</span>
                    {r.registerNumber ? (
                      <span className="ml-1 text-[var(--issm-muted)]">({r.registerNumber})</span>
                    ) : null}
                    <p className="m-0 text-[11px] text-[var(--issm-muted)]">{r.message}</p>
                  </div>
                  <span className="shrink-0 font-semibold text-[var(--issm-ink)]">{r.status}</span>
                </li>
              ))}
            </ul>
          </div>
        </AcademicDialog>
      ) : null}

      {confirmDelete ? (
        <AcademicDialog
          title={`Deactivate ${kind === "students" ? "student" : "faculty"}?`}
          description={
            kind === "faculty"
              ? "This deactivates the faculty profile and login account. It does NOT end teaching, class teacher, or mentorship assignments. To remove an assignment without deactivating the faculty member, use Edit Assignments instead."
              : "This record will be deactivated and kept in history. It will no longer be available for active Academic operations."
          }
          size="sm"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
              {kind === "faculty" ? (
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  onClick={() => {
                    const target = confirmDelete;
                    setConfirmDelete(null);
                    setEditAssignmentsTarget({
                      id: String(target.id),
                      name: String(target.full_name ?? "Faculty"),
                    });
                  }}
                >
                  Edit Assignments Instead
                </Button>
              ) : null}
              <DeleteConfirmButton
                kind={kind}
                id={String(confirmDelete.id)}
                onDone={() => {
                  setConfirmDelete(null);
                  refreshCurrentList();
                }}
              />
            </>
          }
        >
          <p className="text-[13px] text-[var(--issm-ink)]">
            {String(confirmDelete.full_name)} ·{" "}
            {String(
              kind === "students" ? confirmDelete.register_number : confirmDelete.employee_id,
            )}
          </p>
        </AcademicDialog>
      ) : null}

      {editAssignmentsTarget && kind === "faculty" ? (
        <FacultyAssignmentsEditorModal
          facultyId={editAssignmentsTarget.id}
          initialName={editAssignmentsTarget.name}
          onClose={() => setEditAssignmentsTarget(null)}
        />
      ) : null}

      {viewId && kind === "students" ? (
        <StudentProfileActionModal
          studentId={viewId}
          onClose={() => setViewId(null)}
          onOpenAcademicRecord={(id) => {
            setViewId(null);
            setAcademicId(id);
          }}
        />
      ) : null}
      {viewId && kind === "faculty" ? (() => {
        const selectedDirectoryRow = rows.find((row) => String(row.id) === viewId);
        if (selectedDirectoryRow && selectedDirectoryRow.has_teaching_profile === false) {
          return (
            <AcademicDialog
              title={String(selectedDirectoryRow.full_name ?? "Academic Staff Member")}
              description="Campus academic staff directory record (non-teaching)"
              size="sm"
              onClose={() => setViewId(null)}
              footer={
                <Button type="button" size="compact" variant="outline" onClick={() => setViewId(null)}>
                  Close
                </Button>
              }
            >
              <div className="space-y-2 text-[13px] text-[var(--issm-ink)]">
                <p>
                  <span className="text-[var(--issm-muted)]">Role / Designation:</span>{" "}
                  {String(selectedDirectoryRow.primary_role_label ?? "Academic Staff")}
                </p>
                <p>
                  <span className="text-[var(--issm-muted)]">Official Email:</span>{" "}
                  {String(selectedDirectoryRow.official_email ?? "—")}
                </p>
                <p>
                  <span className="text-[var(--issm-muted)]">Status:</span>{" "}
                  {String(selectedDirectoryRow.status ?? "ACTIVE")}
                </p>
                <p className="rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2.5 py-2 text-[12px] text-[var(--issm-muted)]">
                  This staff member is visible in the campus directory by role and does not hold a
                  teaching faculty profile, so they cannot be allocated to subjects or timetable slots.
                </p>
              </div>
            </AcademicDialog>
          );
        }
        return (
          <FacultyProfileActionModal
            facultyId={viewId}
            onClose={() => setViewId(null)}
            onEditAssignments={(id, name) => {
              setViewId(null);
              setEditAssignmentsTarget({ id, name });
            }}
          />
        );
      })() : null}
      {academicId ? (
        <StudentAcademicActionModal
          studentId={academicId}
          onClose={() => setAcademicId(null)}
          onOpenProfile={(id) => {
            setAcademicId(null);
            setViewId(id);
          }}
        />
      ) : null}
    </AcademicsDeskPageChrome>
  );
}

function PeopleFormDialog({
  kind,
  editing,
  onClose,
  onSuccess,
}: {
  kind: Kind;
  editing: Row | null;
  onClose: () => void;
  onSuccess: (result: {
    id?: string;
    name?: string;
    registerNumber?: string;
  }) => void;
}) {
  const toast = useAcademicToast();
  const mode = editing ? "edit" : "create";
  const createAction = kind === "students" ? createStudentAction : createFacultyAction;
  const updateAction = kind === "students" ? updateStudentAction : updateFacultyAction;
  const action = mode === "edit" ? updateAction : createAction;
  const inFlightRef = useRef(false);
  const [result, formAction, pending] = useActionState(
    async (prev: PeopleActionResult | null, formData: FormData) => {
      if (inFlightRef.current) return prev;
      inFlightRef.current = true;
      try {
        const next = await action(formData);
        if (next.ok) {
          toast.success(
            kind === "students"
              ? mode === "edit"
                ? "Student updated successfully."
                : "Student added successfully."
              : mode === "edit"
                ? "Faculty updated successfully."
                : "Faculty added successfully.",
          );
          onSuccess({
            id: next.id,
            name: String(formData.get("fullName") ?? ""),
            registerNumber: String(formData.get("registerNumber") ?? ""),
          });
        } else {
          toast.error(
            academicFeedbackMessage(
              next.message,
              kind === "students"
                ? "Unable to save student. Please try again."
                : "Unable to save faculty. Please try again.",
            ),
          );
        }
        return next;
      } finally {
        inFlightRef.current = false;
      }
    },
    null,
  );

  return (
    <AcademicDialog
      title={
        mode === "edit"
          ? `Edit ${kind === "students" ? "student" : "faculty"}`
          : `Add ${kind === "students" ? "student" : "faculty"}`
      }
      size="workspace"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <ConfirmSubmitButton
            action={mode === "edit" ? "UPDATE" : "SAVE"}
            form="people-form"
            size="compact"
            pending={pending}
            loadingLabel={mode === "edit" ? "Saving..." : "Creating..."}
            recordLabel={
              editing
                ? String(editing.full_name ?? "")
                : undefined
            }
            confirmLabel={mode === "edit" ? "Save changes" : "Create"}
          >
            {mode === "edit" ? "Save changes" : "Create"}
          </ConfirmSubmitButton>
        </>
      }
    >
      <form data-issm-confirm="save" id="people-form" action={formAction} className="space-y-4">
        {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
        {kind === "students" ? (
          <StudentForm defaults={studentDefaults(editing)} result={result} pending={pending} hideSubmit />
        ) : (
          <FacultyForm defaults={facultyDefaults(editing)} result={result} pending={pending} hideSubmit />
        )}
      </form>
    </AcademicDialog>
  );
}

function DeleteConfirmButton({
  kind,
  id,
  onDone,
}: {
  kind: Kind;
  id: string;
  onDone: () => void;
}) {
  const toast = useAcademicToast();
  const action = kind === "students" ? setStudentStatusAction : setFacultyStatusAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PeopleActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) {
        toast.success(
          kind === "students"
            ? "Student deactivated successfully."
            : "Faculty deactivated successfully.",
        );
        onDone();
      } else {
        toast.error(
          academicFeedbackMessage(next.message, "Unable to deactivate. Please try again."),
        );
      }
      return next;
    },
    null,
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value="INACTIVE" />
      <Button
        type="submit"
        size="compact"
        disabled={pending}
        className="bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90"
       loading={pending} loadingLabel="Working...">
        Deactivate
      </Button>
      {result && !result.ok ? <p className="mt-2 text-xs text-destructive">{result.message}</p> : null}
    </form>
  );
}

function StatusButton({
  kind,
  id,
  current,
  onDone,
}: {
  kind: Kind;
  id: string;
  current: string;
  onDone?: () => void;
}) {
  const toast = useAcademicToast();
  const nextStatus = current === "ACTIVE" ? "INACTIVE" : "ACTIVE";
  const action = kind === "students" ? setStudentStatusAction : setFacultyStatusAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PeopleActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) {
        toast.success(
          kind === "students"
            ? nextStatus === "INACTIVE"
              ? "Student deactivated successfully."
              : "Student activated successfully."
            : nextStatus === "INACTIVE"
              ? "Faculty deactivated successfully."
              : "Faculty activated successfully.",
        );
        onDone?.();
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to update status. Please try again."));
      }
      return next;
    },
    null,
  );

  const label = nextStatus === "INACTIVE" ? "Deactivate" : "Reactivate";

  return (
    <form data-issm-confirm="delete" action={formAction} className="inline">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={nextStatus} />
      <AcademicIconAction
        type="submit"
        label={label}
        icon={nextStatus === "INACTIVE" ? "archive" : "restore"}
        variant="ghost"
        disabled={pending}
        data-record-id={id}
      />
      {result && !result.ok ? <p className="mt-1 text-xs text-destructive">{result.message}</p> : null}
    </form>
  );
}

function studentDefaults(row: Row | null) {
  if (!row) return undefined;
  return {
    registerNumber: String(row.register_number ?? ""),
    fullName: String(row.full_name ?? ""),
    officialEmail: String(row.official_email ?? ""),
    mobile: String(row.mobile ?? ""),
    status: String(row.status ?? "ACTIVE"),
  };
}

function facultyDefaults(row: Row | null) {
  if (!row) return undefined;
  return {
    employeeId: String(row.employee_id ?? ""),
    fullName: String(row.full_name ?? ""),
    officialEmail: String(row.official_email ?? ""),
    phone: String(row.phone ?? ""),
    department: String(row.department ?? ""),
    designation: String(row.designation ?? ""),
    status: String(row.status ?? "ACTIVE"),
  };
}
