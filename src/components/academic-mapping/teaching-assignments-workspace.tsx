"use client";

import { useCallback, useMemo, useTransition } from "react";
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
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));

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

  const updateParams = useCallback(
    (patch: Record<string, string | undefined>) => {
      startTransition(() => {
        router.push(hrefFor(patch));
      });
    },
    [hrefFor, router],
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
    { value: "CLASS_TEACHER", label: "Class Teacher" },
  ];
  const isCoordinator =
    basePath === "/academics/coordinator/mappings" ||
    basePath === "/academics/coordinator/scheduling";
  const pageDescription = canManageClassTeacher
    ? "Manage Subject Faculty and Class Teacher assignments for your campus. One active class teacher is enforced per section."
    : "Manage faculty assignments to subjects and classes within your assigned academic scope. Class Teacher assignment is Admin-only.";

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
          <p className="text-[13px] text-muted-foreground">Database is not configured.</p>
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
          <p className="font-semibold">Database is not configured</p>
          <p className="mt-1 text-muted-foreground">
            Teaching assignments are security data. Connect Supabase before creating them.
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
              variant={query.assignmentType === option.value ? "default" : "outline"}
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
        isEmpty={configured && !loadError && items.length === 0}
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
              value={query.search}
              loading={pending}
              label="Search assignments"
              placeholder="Faculty, subject, programme, section…"
              className="min-w-[14rem] flex-1"
              onChange={(value) => updateParams({ search: value, page: "1" })}
            />
            <label className="grid gap-1 text-[12px]">
              <span className="text-muted-foreground">Programme</span>
              <select
                value={query.programmeId ?? ""}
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
                value={query.academicYearId ?? ""}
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
            page={query.page}
            totalPages={totalPages}
            total={total}
            pageSize={query.pageSize}
            pending={pending}
            previousHref={hrefFor({ page: String(Math.max(1, query.page - 1)) })}
            nextHref={hrefFor({ page: String(query.page + 1) })}
            getPageSizeHref={(size) => hrefFor({ pageSize: String(size), page: "1" })}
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
                      value={query.assignmentType}
                      options={typeOptions.filter((row) => row.value)}
                      onChange={(value) => updateParams({ assignmentType: value, page: "1" })}
                    />
                  </th>
                  <th className="px-3 py-2.5 font-semibold">
                    <TableHeaderFilter
                      label="Status"
                      value={query.status}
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
                {items.map((row) => (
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
