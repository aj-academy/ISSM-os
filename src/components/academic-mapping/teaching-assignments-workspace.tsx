"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SubjectAllocationGrid } from "@/components/academic-scheduling/subject-allocation-grid";
import { EndAssignmentButton } from "@/components/academic-mapping/end-assignment-button";
import { MappingCreateDialog } from "@/components/academic-mapping/mapping-create-dialog";
import type { AcademicSchedulingContext } from "@/lib/academic-scheduling";
import {
  DataTablePagination,
  DataTableSearch,
  DataTableShell,
  TableHeaderFilter,
} from "@/components/data-table";
import { Button } from "@/components/ui/button";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import {
  assignmentStatusLabel,
  assignmentTypeLabel,
  type TeachingAssignmentRow,
} from "@/lib/teaching-assignments";
import type { CampusFacultyOption } from "@/types/academic-campus-setup";

type Option = { id: string; label: string; semesterId?: string | null };
type BatchOption = Option & { programmeId: string; academicYearId: string | null };
type SemesterOption = Option & { programmeId: string; sequenceNo?: number };
type SectionOption = Option & {
  batchId: string;
  semesterId: string;
  academicYearId: string | null;
};
type SubjectOption = Option & { programmeId?: string; semesterId?: string | null };

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = value.length <= 10 ? value : value.slice(0, 10);
  return date;
}

export function TeachingAssignmentsWorkspace({
  basePath,
  query,
  items,
  total,
  loadError,
  configured,
  canManageClassTeacher,
  options,
  campusFaculty,
  embedded = false,
  classContext,
  allocationSubjects,
  deskAuthKey = "session",
}: {
  basePath:
    | "/academics/admin/mappings"
    | "/academics/coordinator/mappings"
    | "/academics/admin/scheduling"
    | "/academics/coordinator/scheduling";
  query: {
    page: number;
    pageSize: number;
    search: string;
    status: "ACTIVE" | "ENDED" | "ALL";
    assignmentType: "SUBJECT" | "CLASS_TEACHER" | "ALL";
    academicYearId?: string;
    programmeId?: string;
    batchId?: string;
    semesterId?: string;
    sectionId?: string;
    subjectId?: string;
    facultyProfileId?: string;
  };
  items: TeachingAssignmentRow[];
  total: number;
  loadError?: string;
  configured: boolean;
  canManageClassTeacher: boolean;
  options: {
    faculty: Option[];
    programmes: Option[];
    academicYears: Option[];
    batches: BatchOption[];
    semesters: SemesterOption[];
    sections: SectionOption[];
    subjects: SubjectOption[];
  };
  campusFaculty: CampusFacultyOption[];
  /** Hide the standalone page chrome when rendered inside Academic Scheduling. */
  embedded?: boolean;
  /** Class already chosen in Academic Scheduling. Hides repeated class selectors. */
  classContext?: AcademicSchedulingContext;
  /** Subjects for the selected class, loaded with bounded continuation. */
  allocationSubjects?: Array<{ id: string; label: string; programmeId?: string; semesterId?: string | null }>;
  deskAuthKey?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [liveItems, setLiveItems] = useState(items);
  const [liveTotal, setLiveTotal] = useState(total);
  const [liveQuery, setLiveQuery] = useState(query);
  const [jsonPending, setJsonPending] = useState(false);
  const pageCacheRef = useRef(
    new SoftDeskPageCache<TeachingAssignmentRow>({ ttlMs: 120_000, maxEntries: 32 }),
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
  const [serverSnap, setServerSnap] = useState({ items, total, query });
  if (items !== serverSnap.items || total !== serverSnap.total || query !== serverSnap.query) {
    setServerSnap({ items, total, query });
    setLiveItems(items);
    setLiveTotal(total);
    setLiveQuery(query);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: "academics-teaching-assignments" },
      serverSnap.query,
    );
    cache.set(key, {
      rows: serverSnap.items,
      total: serverSnap.total,
      totalExact: true,
    });
  }, [deskAuthKey, serverSnap]);
  const totalPages = Math.max(1, Math.ceil(liveTotal / liveQuery.pageSize));

  const hrefFor = useCallback(
    (patch: Record<string, string | undefined>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value == null || value === "") next.delete(key);
        else next.set(key, value);
      }
      return `${pathname}?${next.toString()}`;
    },
    [pathname, searchParams],
  );

  const loadAssignmentsJson = useCallback(
    async (patch: Record<string, string | undefined>) => {
      const next = {
        page: Number(patch.page ?? liveQuery.page) || 1,
        pageSize: Number(patch.pageSize ?? liveQuery.pageSize) || liveQuery.pageSize,
        search: patch.search ?? liveQuery.search,
        status: (patch.status ?? liveQuery.status) as "ACTIVE" | "ENDED" | "ALL",
        assignmentType: (patch.assignmentType ?? liveQuery.assignmentType) as
          | "SUBJECT"
          | "CLASS_TEACHER"
          | "ALL",
        programmeId: patch.programmeId !== undefined ? patch.programmeId || undefined : liveQuery.programmeId,
        batchId: patch.batchId !== undefined ? patch.batchId || undefined : liveQuery.batchId,
        semesterId:
          patch.semesterId !== undefined ? patch.semesterId || undefined : liveQuery.semesterId,
        sectionId: patch.sectionId !== undefined ? patch.sectionId || undefined : liveQuery.sectionId,
        subjectId: patch.subjectId !== undefined ? patch.subjectId || undefined : liveQuery.subjectId,
        facultyProfileId:
          patch.facultyProfileId !== undefined
            ? patch.facultyProfileId || undefined
            : liveQuery.facultyProfileId,
        academicYearId:
          patch.academicYearId !== undefined
            ? patch.academicYearId || undefined
            : liveQuery.academicYearId,
      };
      softReplaceUrl(
        hrefFor({
          page: String(next.page),
          pageSize: String(next.pageSize),
          search: next.search || undefined,
          status: next.status,
          assignmentType: next.assignmentType,
          programmeId: next.programmeId,
          batchId: next.batchId,
          semesterId: next.semesterId,
          sectionId: next.sectionId,
          subjectId: next.subjectId,
          facultyProfileId: next.facultyProfileId,
          academicYearId: next.academicYearId,
        }),
      );

      const key = buildSoftDeskPageKey(
        { authKey: deskAuthKey, resource: "academics-teaching-assignments" },
        next,
      );
      const cached = pageCacheRef.current.get(key);
      if (cached) {
        setLiveItems(cached.rows);
        setLiveTotal(cached.total);
        setLiveQuery(next);
        return;
      }

      abortRef.current?.abort();
      const abort = new AbortController();
      abortRef.current = abort;
      const gen = ++fetchGenRef.current;
      setJsonPending(true);
      try {
        const entry = await pageCacheRef.current.load(key, async () => {
          const res = await fetch("/api/academics/mappings/page", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
            signal: abort.signal,
            cache: "no-store",
          });
          const json = (await res.json()) as {
            ok?: boolean;
            message?: string;
            rows?: TeachingAssignmentRow[];
            total?: number;
          };
          if (!res.ok || json.ok === false) {
            throw new Error(json.message || "Assignments could not be loaded.");
          }
          return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
        });
        if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
        setLiveItems(entry.rows);
        setLiveTotal(entry.total);
        setLiveQuery(next);
        void pageCacheRef.current.load(
          buildSoftDeskPageKey(
            { authKey: deskAuthKey, resource: "academics-teaching-assignments" },
            { ...next, page: next.page + 1 },
          ),
          async () => {
            const res = await fetch("/api/academics/mappings/page", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...next, page: next.page + 1 }),
              cache: "no-store",
            });
            const json = (await res.json()) as {
              ok?: boolean;
              rows?: TeachingAssignmentRow[];
              total?: number;
            };
            if (!res.ok || json.ok === false) return null;
            return { rows: json.rows ?? [], total: Number(json.total ?? 0), totalExact: true };
          },
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (gen !== fetchGenRef.current) return;
        startTransition(() => router.push(hrefFor(patch)));
      } finally {
        if (gen === fetchGenRef.current) setJsonPending(false);
      }
    },
    [deskAuthKey, hrefFor, liveQuery, router],
  );

  const updateParams = useCallback(
    (patch: Record<string, string | undefined>) => {
      void loadAssignmentsJson(patch);
    },
    [loadAssignmentsJson],
  );

  const programmeOptions = useMemo(
    () => [{ value: "", label: "All programmes" }, ...options.programmes.map((row) => ({ value: row.id, label: row.label }))],
    [options.programmes],
  );
  const yearOptions = useMemo(
    () => [
      { value: "", label: "All years" },
      ...options.academicYears.map((row) => ({ value: row.id, label: row.label })),
    ],
    [options.academicYears],
  );
  const statusOptions = [
    { value: "ACTIVE", label: "Active" },
    { value: "ENDED", label: "Ended" },
    { value: "ALL", label: "All" },
  ];
  const typeOptions = [
    { value: "ALL", label: "All types" },
    { value: "SUBJECT", label: "Subject Faculty" },
  ];
  const isCoordinator =
    basePath === "/academics/coordinator/mappings" ||
    basePath === "/academics/coordinator/scheduling";
  const pageDescription = canManageClassTeacher
    ? "Manage Subject Faculty assignments for your campus. Historical Class Teacher records remain for attendance where already assigned."
    : "Manage faculty assignments to subjects and classes within your assigned academic scope.";

  if (embedded) {
    return (
      <div className="min-w-0 space-y-3 text-sm">
        <h2 className="text-[16px] font-semibold text-[var(--issm-ink)]">
          Subject & faculty allocation
        </h2>
        {loadError ? (
          <p className="text-sm text-destructive" role="alert">
            {loadError}
          </p>
        ) : null}
        {!configured ? (
          <p className="text-[13px] text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p>
        ) : classContext ? (
          <SubjectAllocationGrid
            context={classContext}
            subjects={allocationSubjects ?? options.subjects}
            faculty={options.faculty}
            assignments={items}
          />
        ) : (
          <p className="text-[13px] text-muted-foreground">Select a class to allocate faculty.</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Teaching Assignments</h1>
        <p className="text-[13px] text-[var(--issm-muted)]">{pageDescription}</p>
      </div>

      {!configured ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4" data-error-state>
          <p className="font-semibold">This page is unavailable</p>
          <p className="mt-1 text-muted-foreground">
            This page cannot be loaded right now. Try again later or contact your administrator.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {typeOptions.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="compact"
              variant={liveQuery.assignmentType === option.value ? "default" : "outline"}
              onClick={() =>
                updateParams({ assignmentType: option.value, page: "1" })
              }
            >
              {option.label}
            </Button>
          ))}
        </div>
        <MappingCreateDialog
          options={options}
          canManageClassTeacher={canManageClassTeacher}
          campusFaculty={campusFaculty}
          primaryActionLabel={isCoordinator ? "Assign Subject Faculty" : "Add Assignment"}
        />
      </div>

      <DataTableShell
        hasError={Boolean(loadError)}
        isEmpty={configured && !loadError && liveItems.length === 0 && !jsonPending}
        error={
          loadError ? (
            <div className="rounded-md border border-destructive/30 p-4">
              <p className="font-semibold text-destructive">Unable to load teaching assignments</p>
              <p className="mt-1 text-muted-foreground">{loadError}</p>
            </div>
          ) : null
        }
        empty={
          <p className="py-6 text-sm text-muted-foreground">
            No teaching assignments match this filter.
          </p>
        }
        toolbar={
          <div className="issm-stack">
            <DataTableSearch
              value={liveQuery.search}
              loading={pending || jsonPending}
              label="Search assignments"
              placeholder="Faculty, subject, programme, section…"
              className="min-w-[14rem] flex-1"
              onChange={(value) => updateParams({ search: value, page: "1" })}
            />
            <label className="grid gap-1 text-[12px]">
              <span className="text-muted-foreground">Programme</span>
              <select
                value={liveQuery.programmeId ?? ""}
                className="h-[34px] min-w-[10rem] rounded-md border border-input bg-background px-2 text-[13px]"
                onChange={(event) =>
                  updateParams({
                    programmeId: event.target.value || undefined,
                    batchId: undefined,
                    semesterId: undefined,
                    sectionId: undefined,
                    subjectId: undefined,
                    page: "1",
                  })
                }
              >
                {programmeOptions.map((option) => (
                  <option key={option.value || "all"} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-[12px]">
              <span className="text-muted-foreground">Academic year</span>
              <select
                value={liveQuery.academicYearId ?? ""}
                className="h-[34px] min-w-[10rem] rounded-md border border-input bg-background px-2 text-[13px]"
                onChange={(event) =>
                  updateParams({
                    academicYearId: event.target.value || undefined,
                    batchId: undefined,
                    sectionId: undefined,
                    page: "1",
                  })
                }
              >
                {yearOptions.map((option) => (
                  <option key={option.value || "all"} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        }
        footer={
          <DataTablePagination
            page={liveQuery.page}
            totalPages={totalPages}
            total={liveTotal}
            pageSize={liveQuery.pageSize}
            pending={pending || jsonPending}
            onPageChange={(nextPage) => updateParams({ page: String(nextPage) })}
            onPageSizeChange={(size) => updateParams({ pageSize: String(size), page: "1" })}
          />
        }
      >
        <div className="overflow-hidden rounded-[12px] border border-[var(--issm-line)] bg-white">
          <div className="issm-table-scroll">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2.5 font-semibold">Campus</th>
                  <th className="px-3 py-2.5 font-semibold">Programme</th>
                  <th className="px-3 py-2.5 font-semibold">Academic Year</th>
                  <th className="px-3 py-2.5 font-semibold">Batch</th>
                  <th className="px-3 py-2.5 font-semibold">Semester</th>
                  <th className="px-3 py-2.5 font-semibold">Section</th>
                  <th className="px-3 py-2.5 font-semibold">Subject</th>
                  <th className="px-3 py-2.5 font-semibold">Faculty</th>
                  <th className="px-3 py-2.5 font-semibold">
                    <TableHeaderFilter
                      label="Type"
                      value={liveQuery.assignmentType}
                      options={typeOptions.filter((row) => row.value)}
                      onChange={(value) => updateParams({ assignmentType: value, page: "1" })}
                    />
                  </th>
                  <th className="px-3 py-2.5 font-semibold">
                    <TableHeaderFilter
                      label="Status"
                      value={liveQuery.status}
                      options={statusOptions}
                      onChange={(value) => updateParams({ status: value, page: "1" })}
                    />
                  </th>
                  <th className="px-3 py-2.5 font-semibold">From</th>
                  <th className="px-3 py-2.5 font-semibold">To</th>
                  <th className="px-3 py-2.5 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {liveItems.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-[var(--issm-line)]/70 last:border-b-0"
                    data-assignment-type={row.assignmentType}
                  >
                    <td className="px-3 py-2.5">{row.campusName}</td>
                    <td className="px-3 py-2.5">{row.programmeName}</td>
                    <td className="px-3 py-2.5">{row.academicYearName}</td>
                    <td className="px-3 py-2.5">{row.batchName}</td>
                    <td className="px-3 py-2.5">{row.semesterName}</td>
                    <td className="px-3 py-2.5">{row.sectionName}</td>
                    <td className="px-3 py-2.5">{row.subjectName}</td>
                    <td className="px-3 py-2.5 font-medium text-[var(--issm-navy)]">
                      {row.facultyName}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex rounded border border-[var(--issm-line)] bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                        {assignmentTypeLabel(row.assignmentType)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">{assignmentStatusLabel(row.status)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {formatDate(row.effectiveFrom)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {formatDate(row.effectiveTo)}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.assignmentType === "SUBJECT" && row.status === "ACTIVE" ? (
                        <EndAssignmentButton id={row.recordId} />
                      ) : row.assignmentType === "CLASS_TEACHER" && row.status === "ACTIVE" ? (
                        <span className="text-[12px] text-muted-foreground">
                          {canManageClassTeacher
                            ? "Replace via Add Assignment"
                            : "View only — Class Teacher is managed by Academics Admin"}
                        </span>
                      ) : (
                        <span className="text-[12px] text-muted-foreground">History kept</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="sr-only">{basePath}</p>
      </DataTableShell>
    </div>
  );
}
