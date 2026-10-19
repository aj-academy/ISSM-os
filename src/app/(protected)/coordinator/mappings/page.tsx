import { MappingCreateDialog } from "@/components/academic-mapping/mapping-create-dialog";
import { EndAssignmentButton } from "@/components/academic-mapping/end-assignment-button";
import { DataTablePagination } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseMappingQuery } from "@/lib/mapping-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listFacultyAssignments } from "@/server/services/academic-mapping/assignments";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";

export const dynamic = "force-dynamic";

export default async function CoordinatorMappingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const query = parseMappingQuery(params);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let items: Record<string, unknown>[] = [];
  let total = 0;
  const options = await listAcademicSelectOptions();

  if (configured) {
    try {
      const list = await listFacultyAssignments(query);
      items = list.items as Record<string, unknown>[];
      total = list.total;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Mappings could not be loaded.";
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / query.pageSize));
  const groups = groupAssignments(items);

  function hrefFor(patch: { page?: number; pageSize?: number }) {
    const next = new URLSearchParams();
    next.set("page", String(patch.page ?? query.page));
    next.set("pageSize", String(patch.pageSize ?? query.pageSize));
    next.set("status", query.status);
    if (query.programmeId) next.set("programmeId", query.programmeId);
    if (query.facultyProfileId) next.set("facultyProfileId", query.facultyProfileId);
    return `/academics/coordinator/mappings?${next.toString()}`;
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Faculty Mapping</h1>
        <p className="text-[13px] text-[var(--issm-muted)]">
          One faculty member can teach multiple subjects in the same class. Assignments are grouped
          below.
        </p>
      </div>

      {!configured ? (
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <p className="font-semibold">Database is not configured</p>
          <p className="mt-1 text-muted-foreground">
            Connect Supabase before managing faculty mappings in your scope.
          </p>
        </div>
      ) : null}
      {loadError ? (
        <div className="rounded-md border border-destructive/30 p-4">
          <p className="font-semibold text-destructive">Unable to load mappings</p>
          <p className="mt-1 text-muted-foreground">{loadError}</p>
        </div>
      ) : null}

      <div className="space-y-3">
        <form method="get" className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
          <label className="grid gap-1 text-[13px]">
            <span className="text-muted-foreground">Assignment status</span>
            <select
              name="status"
              defaultValue={query.status}
              className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
            >
              <option value="ACTIVE">Active</option>
              <option value="ENDED">Ended</option>
              <option value="ALL">All</option>
            </select>
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="text-muted-foreground">Programme</span>
            <select
              name="programmeId"
              defaultValue={query.programmeId ?? ""}
              className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
            >
              <option value="">All programmes</option>
              {options.programmes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="text-muted-foreground">Faculty</span>
            <select
              name="facultyProfileId"
              defaultValue={query.facultyProfileId ?? ""}
              className="h-[34px] rounded-md border border-input bg-background px-3 text-[13px]"
            >
              <option value="">All faculty</option>
              {options.faculty.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <input type="hidden" name="page" value="1" />
          <input type="hidden" name="pageSize" value={String(query.pageSize)} />
          <div className="flex items-end">
            <Button type="submit" size="compact" variant="secondary">
              Apply filters
            </Button>
          </div>
        </form>

        {configured && items.length === 0 && !loadError ? (
          <p className="py-6 text-sm text-muted-foreground">No mappings are visible in your scope.</p>
        ) : null}

        {groups.length > 0 ? (
          <div className="space-y-3">
            {groups.map((group) => (
              <div key={group.key} className="rounded-md border border-[var(--issm-line)] bg-white p-3">
                <p className="text-[14px] font-semibold text-[var(--issm-ink)]">{group.faculty}</p>
                <p className="text-[12px] text-[var(--issm-muted)]">{group.classLabel}</p>
                <ul className="mt-2 space-y-1.5">
                  {group.subjects.map((subject) => (
                    <li
                      key={subject.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] px-2 py-1.5"
                    >
                      <span>{subject.name}</span>
                      <span className="flex items-center gap-2 text-[12px] text-[var(--issm-muted)]">
                        {subject.status}
                        {subject.status === "ACTIVE" ? (
                          <EndAssignmentButton id={subject.id} />
                        ) : (
                          <span>History kept</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : null}

        <DataTablePagination
          page={query.page}
          totalPages={pageCount}
          total={total}
          pageSize={query.pageSize}
          getPageHref={(nextPage) => hrefFor({ page: nextPage })}
          getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
        />
      </div>

      <MappingCreateDialog options={options} />
    </div>
  );
}

function groupAssignments(items: Record<string, unknown>[]) {
  const map = new Map<
    string,
    {
      key: string;
      faculty: string;
      classLabel: string;
      subjects: Array<{ id: string; name: string; status: string }>;
    }
  >();

  for (const row of items) {
    const faculty = String(row.faculty_label ?? "Faculty");
    const programme = nested(row.programmes, "name");
    const semester = nested(row.semesters, "name");
    const section = nested(row.sections, "name");
    const classLabel = `${programme} · ${semester} · ${section}`;
    const key = `${String(row.faculty_profile_id ?? faculty)}|${String(row.programme_id)}|${String(row.semester_id)}|${String(row.section_id)}`;
    const existing = map.get(key) ?? {
      key,
      faculty,
      classLabel,
      subjects: [],
    };
    existing.subjects.push({
      id: String(row.id),
      name: nested(row.subjects, "name"),
      status: String(row.status),
    });
    map.set(key, existing);
  }

  return [...map.values()];
}

function nested(value: unknown, key: string) {
  if (value && typeof value === "object" && key in value) {
    return String((value as Record<string, unknown>)[key] ?? "—");
  }
  return "—";
}
