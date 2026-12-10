"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Field } from "@/components/academic/fields";
import { AssignmentForm } from "@/components/academic-mapping/placement-form";
import {
  AcademicsDeskFilterBar,
  AcademicsDeskInlineField,
  academicsDeskSelectClass,
} from "@/components/academics/desk/academics-desk-filter-bar";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { AcademicsOperationProgress } from "@/components/academics/desk/academics-operation-progress";
import {
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { DataTablePagination, DataTableSearch } from "@/components/data-table";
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
import { formatDisplayDate } from "@/lib/datetime/display-format";
import { ACADEMICS_DESK_PAGE_SIZES } from "@/lib/academics/desk-table";
import { assignmentStatusLabel, type TeachingAssignmentRow } from "@/lib/teaching-assignments";
import {
  endAssignmentAction,
  reactivateAssignmentAction,
  updateAssignmentAction,
} from "@/server/actions/academic-mapping";

export type FacultyAssignmentSelectOptions = {
  campusId?: string | null;
  faculty: Array<{ id: string; label: string }>;
  programmes: Array<{ id: string; label: string }>;
  academicYears: Array<{ id: string; label: string }>;
  batches: Array<{ id: string; label: string; programmeId: string; academicYearId: string | null }>;
  semesters: Array<{ id: string; label: string; programmeId: string; sequenceNo?: number }>;
  sections: Array<{
    id: string;
    label: string;
    batchId: string;
    semesterId: string;
    academicYearId: string | null;
    programmeId?: string;
  }>;
  subjects: Array<{ id: string; label: string; programmeId?: string; semesterId?: string | null }>;
};

export type FacultyAssignmentFilterState = {
  page: number;
  pageSize: number;
  search: string;
  status: "ACTIVE" | "ENDED" | "ALL";
  programmeId: string;
  academicYearId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string;
  facultyProfileId: string;
};

type Props = {
  configured: boolean;
  loadError?: string;
  campusName: string | null;
  deskAuthKey: string;
  initialRows: TeachingAssignmentRow[];
  initialTotal: number;
  initialFilters: FacultyAssignmentFilterState;
  initialOptions: FacultyAssignmentSelectOptions;
  openCreateSignal?: number;
};

export function FacultyAssignmentsPanel({
  configured,
  loadError: initialLoadError,
  campusName,
  deskAuthKey,
  initialRows,
  initialTotal,
  initialFilters,
  initialOptions,
  openCreateSignal = 0,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const toast = useAcademicToast();

  const [rows, setRows] = useState(initialRows);
  const [total, setTotal] = useState(initialTotal);
  const [filters, setFilters] = useState<FacultyAssignmentFilterState>(initialFilters);
  const [options, setOptions] = useState<FacultyAssignmentSelectOptions>(initialOptions);
  const [loadError, setLoadError] = useState<string | undefined>(initialLoadError);
  const [jsonPending, setJsonPending] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [viewing, setViewing] = useState<TeachingAssignmentRow | null>(null);
  const [editing, setEditing] = useState<TeachingAssignmentRow | null>(null);
  const [ending, setEnding] = useState<TeachingAssignmentRow | null>(null);
  const [reactivating, setReactivating] = useState<TeachingAssignmentRow | null>(null);
  const [mutationPending, setMutationPending] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);
  const [editEffectiveFrom, setEditEffectiveFrom] = useState("");
  const [editEffectiveTo, setEditEffectiveTo] = useState("");
  const [editReason, setEditReason] = useState("");

  const [effectiveAuthKey, setEffectiveAuthKey] = useState(deskAuthKey);
  const [syncedDeskAuthKey, setSyncedDeskAuthKey] = useState(deskAuthKey);
  if (deskAuthKey !== syncedDeskAuthKey) {
    setSyncedDeskAuthKey(deskAuthKey);
    setEffectiveAuthKey(deskAuthKey);
    setJsonPending(false);
  }

  const [syncedOpenSignal, setSyncedOpenSignal] = useState(openCreateSignal);
  if (openCreateSignal !== syncedOpenSignal) {
    setSyncedOpenSignal(openCreateSignal);
    if (openCreateSignal > 0) setCreateOpen(true);
  }

  const [serverSnap, setServerSnap] = useState({
    initialRows,
    initialTotal,
    initialFilters,
    initialOptions,
    initialLoadError,
  });
  if (
    initialRows !== serverSnap.initialRows ||
    initialTotal !== serverSnap.initialTotal ||
    initialFilters !== serverSnap.initialFilters ||
    initialOptions !== serverSnap.initialOptions ||
    initialLoadError !== serverSnap.initialLoadError
  ) {
    setServerSnap({
      initialRows,
      initialTotal,
      initialFilters,
      initialOptions,
      initialLoadError,
    });
    setRows(initialRows);
    setTotal(initialTotal);
    setFilters(initialFilters);
    setOptions(initialOptions);
    setLoadError(initialLoadError);
    setJsonPending(false);
  }

  const propAuthKeyRef = useRef(deskAuthKey);
  const activeAuthRef = useRef(effectiveAuthKey);
  const routerRef = useRef(router);
  const fetchGenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const campusSwitchHandlerRef = useRef<(campusId?: string) => void>(() => {});
  const pageCacheRef = useRef(
    new SoftDeskPageCache<TeachingAssignmentRow>({ ttlMs: 60_000, maxEntries: 32 }),
  );
  const hydratedSnapRef = useRef<unknown>(null);

  useEffect(() => {
    routerRef.current = router;
    propAuthKeyRef.current = deskAuthKey;
    activeAuthRef.current = effectiveAuthKey;
  }, [router, deskAuthKey, effectiveAuthKey]);

  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      abortRef.current?.abort();
      cache.dispose();
    };
  }, []);

  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(activeAuthRef.current);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
    }
    hydratedSnapRef.current = serverSnap;
    if (!configured || serverSnap.initialLoadError || activeAuthRef.current !== deskAuthKey) return;
    markSoftDeskAuthVerified(deskAuthKey);
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-faculty-assignments" },
      { ...serverSnap.initialFilters, search: serverSnap.initialFilters.search.trim() },
    );
    cache.set(key, {
      rows: serverSnap.initialRows,
      total: serverSnap.initialTotal,
      totalExact: true,
    });
  }, [configured, deskAuthKey, serverSnap]);

  const buildUrl = useCallback(
    (next: FacultyAssignmentFilterState) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", "faculty-assignments");
      params.set("page", String(next.page));
      params.set("pageSize", String(next.pageSize));
      params.set("status", next.status);
      if (next.search.trim()) params.set("search", next.search.trim());
      else params.delete("search");
      if (next.programmeId) params.set("programmeId", next.programmeId);
      else params.delete("programmeId");
      if (next.academicYearId) params.set("academicYearId", next.academicYearId);
      else params.delete("academicYearId");
      if (next.semesterId) params.set("semesterId", next.semesterId);
      else params.delete("semesterId");
      if (next.sectionId) params.set("sectionId", next.sectionId);
      else params.delete("sectionId");
      if (next.subjectId) params.set("subjectId", next.subjectId);
      else params.delete("subjectId");
      if (next.facultyProfileId) params.set("facultyProfileId", next.facultyProfileId);
      else params.delete("facultyProfileId");
      return `${pathname}?${params.toString()}`;
    },
    [pathname, searchParams],
  );

  const loadAssignments = useCallback(
    async (
      patch: Partial<FacultyAssignmentFilterState>,
      config?: {
        bypassCache?: boolean;
        includeOptions?: boolean;
        authOverride?: string;
      },
    ) => {
      if (!configured) return;
      const activeAuth = config?.authOverride ?? activeAuthRef.current;
      const next: FacultyAssignmentFilterState = {
        ...filters,
        ...patch,
      };
      softReplaceUrl(buildUrl(next));

      const cache = pageCacheRef.current;
      cache.bindAuthKey(activeAuth);
      const cacheKey = buildSoftDeskPageKey(
        { authKey: activeAuth, resource: "academics-faculty-assignments" },
        { ...next, search: next.search.trim() },
      );

      if (!config?.bypassCache && !config?.includeOptions) {
        const cached = cache.get(cacheKey);
        if (cached && isSoftDeskCacheWithinAuthContract(activeAuth)) {
          setFilters(next);
          setRows(cached.rows);
          setTotal(cached.total);
          setLoadError(undefined);
          return;
        }
      }

      abortRef.current?.abort();
      const abort = new AbortController();
      abortRef.current = abort;
      const gen = ++fetchGenRef.current;
      setFilters(next);
      setJsonPending(true);
      setLoadError(undefined);

      const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(activeAuth);
      try {
        const res = await fetch("/api/academics/mappings/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            page: next.page,
            pageSize: next.pageSize,
            search: next.search.trim(),
            status: next.status,
            assignmentType: "SUBJECT",
            programmeId: next.programmeId || undefined,
            academicYearId: next.academicYearId || undefined,
            semesterId: next.semesterId || undefined,
            sectionId: next.sectionId || undefined,
            subjectId: next.subjectId || undefined,
            facultyProfileId: next.facultyProfileId || undefined,
            includeOptions: Boolean(config?.includeOptions),
            ...(expectedCampusId ? { expectedCampusId } : {}),
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          rows?: TeachingAssignmentRow[];
          total?: number;
          options?: FacultyAssignmentSelectOptions | null;
        };
        if (gen !== fetchGenRef.current || abort.signal.aborted) return;
        if (res.status === 401 || res.status === 403) {
          markSoftDeskAuthRevoked(activeAuth);
          cache.clear();
          setRows([]);
          setTotal(0);
          setLoadError(json.message || "Your access to this campus is no longer active.");
          routerRef.current.refresh();
          return;
        }
        if (!res.ok || json.ok === false) {
          setLoadError(json.message || "Faculty assignments could not be loaded.");
          return;
        }
        markSoftDeskAuthVerified(activeAuth);
        const loadedRows = json.rows ?? [];
        const loadedTotal = Number(json.total ?? loadedRows.length);
        cache.set(cacheKey, {
          rows: loadedRows,
          total: loadedTotal,
          totalExact: true,
        });
        setRows(loadedRows);
        setTotal(loadedTotal);
        if (json.options) {
          setOptions(json.options);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (gen !== fetchGenRef.current) return;
        setLoadError(
          error instanceof Error ? error.message : "Faculty assignments could not be loaded.",
        );
      } finally {
        if (gen === fetchGenRef.current) setJsonPending(false);
      }
    },
    [buildUrl, configured, filters],
  );

  useEffect(() => {
    campusSwitchHandlerRef.current = (campusId?: string) => {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      const baseAuth = propAuthKeyRef.current;
      const nextAuthKey = campusId ? withSoftDeskAuthCampus(baseAuth, campusId) : baseAuth;
      pageCacheRef.current.bindAuthKey(nextAuthKey);
      activeAuthRef.current = nextAuthKey;
      setEffectiveAuthKey(nextAuthKey);
      setCreateOpen(false);
      setViewing(null);
      setEditing(null);
      setEnding(null);
      setReactivating(null);
      void loadAssignments(
        {
          page: 1,
          programmeId: "",
          academicYearId: "",
          semesterId: "",
          sectionId: "",
          subjectId: "",
          facultyProfileId: "",
        },
        { bypassCache: true, includeOptions: true, authOverride: nextAuthKey },
      );
    };
  });

  useEffect(() => {
    const onCampusChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ campusId?: string }>).detail;
      campusSwitchHandlerRef.current(detail?.campusId);
    };
    const onFocusRevalidate = () => {
      if (document.visibilityState === "hidden") return;
      void validateSoftDeskAuthScope(activeAuthRef.current).then((res) => {
        if (!res.ok) {
          pageCacheRef.current.clear();
          setRows([]);
          setTotal(0);
          setLoadError(res.message || "Session or campus access changed.");
          routerRef.current.refresh();
        }
      });
    };
    window.addEventListener("issm:campus-changed", onCampusChanged);
    window.addEventListener("focus", onFocusRevalidate);
    document.addEventListener("visibilitychange", onFocusRevalidate);
    const unsub = subscribeSoftDeskCacheClear(() => {
      fetchGenRef.current += 1;
      abortRef.current?.abort();
      pageCacheRef.current.clear();
      setRows([]);
      setTotal(0);
    });
    return () => {
      window.removeEventListener("issm:campus-changed", onCampusChanged);
      window.removeEventListener("focus", onFocusRevalidate);
      document.removeEventListener("visibilitychange", onFocusRevalidate);
      unsub();
    };
  }, []);

  useEffect(() => {
    function onSaved(event: Event) {
      const detail = (event as CustomEvent<{ ok?: boolean }>).detail;
      if (detail?.ok) {
        setCreateOpen(false);
        pageCacheRef.current.clear();
        void loadAssignments(
          { page: 1 },
          { bypassCache: true, includeOptions: true },
        );
        routerRef.current.refresh();
      }
    }
    window.addEventListener("issm:mapping-assignment-saved", onSaved);
    return () => window.removeEventListener("issm:mapping-assignment-saved", onSaved);
  }, [loadAssignments]);

  const yearOptions = useMemo(() => {
    if (!filters.programmeId) return options.academicYears;
    const yearIds = new Set(
      options.batches
        .filter((b) => b.programmeId === filters.programmeId && b.academicYearId)
        .map((b) => b.academicYearId as string),
    );
    const matched = options.academicYears.filter((row) => yearIds.has(row.id));
    return matched.length > 0 ? matched : options.academicYears;
  }, [filters.programmeId, options.academicYears, options.batches]);

  const semesterOptions = useMemo(
    () =>
      options.semesters.filter(
        (row) => !filters.programmeId || row.programmeId === filters.programmeId,
      ),
    [filters.programmeId, options.semesters],
  );

  const sectionOptions = useMemo(
    () =>
      options.sections.filter((row) => {
        if (filters.programmeId && row.programmeId && row.programmeId !== filters.programmeId) {
          return false;
        }
        if (
          filters.academicYearId &&
          row.academicYearId &&
          row.academicYearId !== filters.academicYearId
        ) {
          return false;
        }
        if (filters.semesterId && row.semesterId !== filters.semesterId) return false;
        return true;
      }),
    [filters.academicYearId, filters.programmeId, filters.semesterId, options.sections],
  );

  const subjectOptions = useMemo(
    () =>
      options.subjects.filter((row) => {
        if (filters.programmeId && row.programmeId && row.programmeId !== filters.programmeId) {
          return false;
        }
        if (filters.semesterId && row.semesterId && row.semesterId !== filters.semesterId) {
          return false;
        }
        return true;
      }),
    [filters.programmeId, filters.semesterId, options.subjects],
  );

  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  async function submitEdit() {
    if (!editing || mutationPending) return;
    setMutationPending(true);
    try {
      const formData = new FormData();
      formData.set("id", editing.recordId);
      formData.set("effectiveFrom", editEffectiveFrom);
      formData.set("effectiveTo", editEffectiveTo);
      formData.set("changeReason", editReason);
      const res = await updateAssignmentAction(formData);
      if (res.ok) {
        toast.success("Faculty assignment updated successfully.");
        setEditing(null);
        pageCacheRef.current.clear();
        await loadAssignments({}, { bypassCache: true });
        router.refresh();
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to update assignment."));
      }
    } finally {
      setMutationPending(false);
    }
  }

  async function submitEnd() {
    if (!ending || mutationPending) return;
    setMutationPending(true);
    try {
      const formData = new FormData();
      formData.set("id", ending.recordId);
      formData.set("effectiveTo", todayIso);
      const res = await endAssignmentAction(formData);
      setEnding(null);
      if (res.ok) {
        toast.success("Faculty assignment deactivated. Historical records are preserved.");
        pageCacheRef.current.clear();
        await loadAssignments({}, { bypassCache: true });
        router.refresh();
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to deactivate assignment."));
      }
    } finally {
      setMutationPending(false);
    }
  }

  async function submitReactivate() {
    if (!reactivating || mutationPending) return;
    setMutationPending(true);
    try {
      const formData = new FormData();
      formData.set("id", reactivating.recordId);
      if (reactivating.effectiveFrom) {
        formData.set("effectiveFrom", reactivating.effectiveFrom.slice(0, 10));
      }
      const res = await reactivateAssignmentAction(formData);
      setReactivating(null);
      if (res.ok) {
        toast.success("Faculty assignment reactivated successfully.");
        pageCacheRef.current.clear();
        await loadAssignments({}, { bypassCache: true });
        router.refresh();
      } else {
        toast.error(academicFeedbackMessage(res.message, "Unable to reactivate assignment."));
      }
    } finally {
      setMutationPending(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="faculty-assignments-panel">
      <AcademicsOperationProgress active={jsonPending} label="Loading faculty assignments…" />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Map active campus-authorized faculty to subjects and sections. Timetable, Attendance,
          Assessments, and Marks use these canonical assignments.
        </p>
        {configured ? (
          <Button
            type="button"
            size="compact"
            onClick={() => setCreateOpen(true)}
            data-action="ADD_FACULTY_ASSIGNMENT"
          >
            Add Faculty Assignment
          </Button>
        ) : null}
      </div>

      {loadError ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-[13px]" role="alert">
          <p className="font-semibold text-destructive">Unable to load faculty assignments</p>
          <p className="mt-1 text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      <AcademicsDeskFilterBar
        busy={jsonPending}
        onGo={() => void loadAssignments({ page: 1 })}
        fields={
          <>
            <AcademicsDeskInlineField label="Programme">
              <select
                aria-label="Filter by programme"
                className={academicsDeskSelectClass}
                value={filters.programmeId}
                disabled={jsonPending}
                onChange={(event) =>
                  void loadAssignments({
                    programmeId: event.target.value,
                    academicYearId: "",
                    semesterId: "",
                    sectionId: "",
                    subjectId: "",
                    page: 1,
                  })
                }
              >
                <option value="">All programmes</option>
                {options.programmes.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </AcademicsDeskInlineField>

            <AcademicsDeskInlineField label="Academic Year">
              <select
                aria-label="Filter by academic year"
                className={academicsDeskSelectClass}
                value={filters.academicYearId}
                disabled={jsonPending}
                onChange={(event) =>
                  void loadAssignments({
                    academicYearId: event.target.value,
                    sectionId: "",
                    page: 1,
                  })
                }
              >
                <option value="">All years</option>
                {yearOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </AcademicsDeskInlineField>

            <AcademicsDeskInlineField label="Semester">
              <select
                aria-label="Filter by semester"
                className={academicsDeskSelectClass}
                value={filters.semesterId}
                disabled={jsonPending}
                onChange={(event) =>
                  void loadAssignments({
                    semesterId: event.target.value,
                    sectionId: "",
                    subjectId: "",
                    page: 1,
                  })
                }
              >
                <option value="">All semesters</option>
                {semesterOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </AcademicsDeskInlineField>

            <AcademicsDeskInlineField label="Section">
              <select
                aria-label="Filter by section"
                className={academicsDeskSelectClass}
                value={filters.sectionId}
                disabled={jsonPending}
                onChange={(event) =>
                  void loadAssignments({
                    sectionId: event.target.value,
                    page: 1,
                  })
                }
              >
                <option value="">All sections</option>
                {sectionOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </AcademicsDeskInlineField>

            <AcademicsDeskInlineField label="Subject">
              <select
                aria-label="Filter by subject"
                className={academicsDeskSelectClass}
                value={filters.subjectId}
                disabled={jsonPending}
                onChange={(event) =>
                  void loadAssignments({
                    subjectId: event.target.value,
                    page: 1,
                  })
                }
              >
                <option value="">All subjects</option>
                {subjectOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </AcademicsDeskInlineField>

            <AcademicsDeskInlineField label="Faculty">
              <select
                aria-label="Filter by faculty"
                className={academicsDeskSelectClass}
                value={filters.facultyProfileId}
                disabled={jsonPending}
                onChange={(event) =>
                  void loadAssignments({
                    facultyProfileId: event.target.value,
                    page: 1,
                  })
                }
              >
                <option value="">All faculty</option>
                {options.faculty.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </AcademicsDeskInlineField>

            <AcademicsDeskInlineField label="Status">
              <select
                aria-label="Filter by status"
                className={academicsDeskSelectClass}
                value={filters.status}
                disabled={jsonPending}
                onChange={(event) =>
                  void loadAssignments({
                    status: event.target.value as "ACTIVE" | "ENDED" | "ALL",
                    page: 1,
                  })
                }
              >
                <option value="ACTIVE">Active</option>
                <option value="ENDED">Ended</option>
                <option value="ALL">All</option>
              </select>
            </AcademicsDeskInlineField>
          </>
        }
      />

      <AdmissionsSectionCard
        title="Faculty Assignments"
        className={jsonPending ? "opacity-60" : undefined}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AcademicsDeskKpiChips
              items={[
                {
                  key: "TOTAL",
                  label: "Total",
                  value: total,
                  active: filters.status === "ALL",
                },
                {
                  key: "ACTIVE",
                  label: "Active",
                  value: filters.status === "ACTIVE" ? total : null,
                  active: filters.status === "ACTIVE",
                },
                {
                  key: "ENDED",
                  label: "Ended",
                  value: filters.status === "ENDED" ? total : null,
                  active: filters.status === "ENDED",
                },
              ]}
              ariaLabel="Faculty assignment summary counts"
            />
            <DataTableSearch
              value={filters.search}
              loading={jsonPending}
              label="Search faculty assignments"
              placeholder="Faculty, subject, programme, section…"
              className="min-w-[15rem]"
              onChange={(value) => void loadAssignments({ search: value, page: 1 })}
            />
          </div>

          {rows.length === 0 && !jsonPending ? (
            <div
              className="rounded-md border border-dashed border-[var(--issm-line)] bg-[#fafbfd] p-6 text-center"
              data-testid="faculty-assignments-empty"
            >
              <p className="text-[14px] font-medium text-[var(--issm-ink)]">
                No faculty assignments found for the current campus and filters.
              </p>
              <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
                Assign an existing active campus faculty member to one or more subjects and sections.
              </p>
              {configured ? (
                <div className="mt-3">
                  <Button type="button" size="compact" onClick={() => setCreateOpen(true)}>
                    Add Faculty Assignment
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[8px] border border-[var(--issm-line)] bg-white">
              <div className="issm-table-scroll">
                <table className="w-full min-w-[1050px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--issm-line)] bg-[#f7f8fb] text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                      <th className="px-3 py-2.5">Campus</th>
                      <th className="px-3 py-2.5">Programme</th>
                      <th className="px-3 py-2.5">Academic Year / Batch</th>
                      <th className="px-3 py-2.5">Semester</th>
                      <th className="px-3 py-2.5">Section</th>
                      <th className="px-3 py-2.5">Subject</th>
                      <th className="px-3 py-2.5">Faculty</th>
                      <th className="px-3 py-2.5">Start Date</th>
                      <th className="px-3 py-2.5">End Date</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-[var(--issm-line)]/70 last:border-b-0"
                        data-assignment-id={row.recordId}
                      >
                        <td className="px-3 py-2.5">{row.campusName}</td>
                        <td className="px-3 py-2.5">{row.programmeName}</td>
                        <td className="px-3 py-2.5">
                          {row.academicYearName !== "—"
                            ? `${row.academicYearName} · ${row.batchName}`
                            : row.batchName}
                        </td>
                        <td className="px-3 py-2.5">{row.semesterName}</td>
                        <td className="px-3 py-2.5">{row.sectionName}</td>
                        <td className="px-3 py-2.5">{row.subjectName}</td>
                        <td className="px-3 py-2.5 font-medium text-[var(--issm-navy)]">
                          {row.facultyName}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {formatDisplayDate(row.effectiveFrom)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {formatDisplayDate(row.effectiveTo)}
                        </td>
                        <td className="px-3 py-2.5">
                          <AdmissionsStatusBadge
                            label={assignmentStatusLabel(row.status)}
                            tone={row.status === "ACTIVE" ? "success" : "neutral"}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <AcademicIconActions>
                            <AcademicIconAction
                              label={`View ${row.subjectName}`}
                              icon="view"
                              data-action="VIEW"
                              data-record-id={row.recordId}
                              onClick={() => setViewing(row)}
                            />
                            {row.status === "ACTIVE" ? (
                              <>
                                <AcademicIconAction
                                  label={`Edit ${row.subjectName}`}
                                  icon="edit"
                                  data-action="EDIT"
                                  data-record-id={row.recordId}
                                  onClick={() => {
                                    setEditEffectiveFrom(row.effectiveFrom?.slice(0, 10) ?? todayIso);
                                    setEditEffectiveTo(row.effectiveTo?.slice(0, 10) ?? "");
                                    setEditReason(row.changeReason ?? "");
                                    setEditing(row);
                                  }}
                                />
                                <AcademicIconAction
                                  label={`Deactivate ${row.subjectName}`}
                                  icon="archive"
                                  data-action="DEACTIVATE"
                                  data-record-id={row.recordId}
                                  onClick={() => setEnding(row)}
                                />
                              </>
                            ) : (
                              <AcademicIconAction
                                label={`Reactivate ${row.subjectName}`}
                                icon="restore"
                                data-action="REACTIVATE"
                                data-record-id={row.recordId}
                                onClick={() => setReactivating(row)}
                              />
                            )}
                          </AcademicIconActions>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <DataTablePagination
            page={filters.page}
            totalPages={totalPages}
            total={total}
            pageSize={filters.pageSize}
            pageSizeOptions={[...ACADEMICS_DESK_PAGE_SIZES]}
            pending={jsonPending}
            onPageChange={(nextPage) => void loadAssignments({ page: nextPage })}
            onPageSizeChange={(nextSize) =>
              void loadAssignments({ pageSize: nextSize, page: 1 })
            }
          />
        </div>
      </AdmissionsSectionCard>

      {createOpen ? (
        <AcademicDialog
          title="Add Faculty Assignment"
          size="workspace"
          onClose={() => setCreateOpen(false)}
          footer={
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="compact" form="setup-faculty-assignment-form">
                Save Assignment
              </Button>
            </>
          }
        >
          <AssignmentForm
            options={options}
            campusName={campusName}
            initialContext={{
              programmeId: filters.programmeId || undefined,
              academicYearId: filters.academicYearId || undefined,
              semesterId: filters.semesterId || undefined,
              sectionId: filters.sectionId || undefined,
              subjectId: filters.subjectId || undefined,
              facultyProfileId: filters.facultyProfileId || undefined,
            }}
            formId="setup-faculty-assignment-form"
            hideSubmit
          />
        </AcademicDialog>
      ) : null}

      {viewing ? (
        <AcademicDialog
          title="View Faculty Assignment"
          size="workspace"
          onClose={() => setViewing(null)}
          footer={
            <Button type="button" size="compact" variant="outline" onClick={() => setViewing(null)}>
              Close
            </Button>
          }
        >
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              ["Campus", viewing.campusName],
              ["Programme", viewing.programmeName],
              ["Academic Year", viewing.academicYearName],
              ["Batch", viewing.batchName],
              ["Semester", viewing.semesterName],
              ["Section", viewing.sectionName],
              ["Subject", viewing.subjectName],
              ["Faculty", viewing.facultyName],
              ["Effective Start Date", formatDisplayDate(viewing.effectiveFrom)],
              ["Effective End Date", formatDisplayDate(viewing.effectiveTo)],
              ["Status", assignmentStatusLabel(viewing.status)],
              ["Reason", viewing.changeReason ?? "—"],
            ].map(([label, val]) => (
              <div
                key={label}
                className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2"
              >
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  {label}
                </dt>
                <dd className="mt-1 text-[13px] text-[var(--issm-ink)]">{val}</dd>
              </div>
            ))}
          </dl>
        </AcademicDialog>
      ) : null}

      {editing ? (
        <AcademicDialog
          title="Edit Faculty Assignment"
          size="workspace"
          onClose={() => setEditing(null)}
          footer={
            <>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={mutationPending}
                onClick={() => setEditing(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="compact"
                loading={mutationPending}
                loadingLabel="Saving…"
                onClick={() => void submitEdit()}
              >
                Save Changes
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-[13px] text-[var(--issm-muted)]">
              {editing.facultyName} · {editing.subjectName} · {editing.sectionName}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field name="editEffectiveFrom" label="Effective start date">
                <input
                  id="editEffectiveFrom"
                  type="date"
                  value={editEffectiveFrom}
                  onChange={(event) => setEditEffectiveFrom(event.target.value)}
                  className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
                />
              </Field>
              <Field name="editEffectiveTo" label="Effective end date (optional)">
                <input
                  id="editEffectiveTo"
                  type="date"
                  value={editEffectiveTo}
                  onChange={(event) => setEditEffectiveTo(event.target.value)}
                  className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
                />
              </Field>
            </div>
            <Field name="editReason" label="Change reason (optional)">
              <input
                id="editReason"
                type="text"
                value={editReason}
                onChange={(event) => setEditReason(event.target.value)}
                className="flex h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
              />
            </Field>
          </div>
        </AcademicDialog>
      ) : null}

      {ending ? (
        <AcademicConfirmDialog
          title="Deactivate faculty assignment?"
          message={`Ending ${ending.facultyName} for ${ending.subjectName} (${ending.sectionName}) keeps existing attendance, assessments, marks, and history intact.`}
          confirmLabel="Deactivate Assignment"
          destructive
          pending={mutationPending}
          onClose={() => setEnding(null)}
          onConfirm={() => void submitEnd()}
        />
      ) : null}

      {reactivating ? (
        <AcademicConfirmDialog
          title="Reactivate faculty assignment?"
          message={`Reactivating ${reactivating.facultyName} for ${reactivating.subjectName} (${reactivating.sectionName}) restores active teaching assignment status.`}
          confirmLabel="Reactivate Assignment"
          pending={mutationPending}
          onClose={() => setReactivating(null)}
          onConfirm={() => void submitReactivate()}
        />
      ) : null}
    </div>
  );
}
