import { AssignmentForm } from "@/components/academic-mapping/placement-form";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseMappingQuery } from "@/lib/mapping-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listFacultyAssignments } from "@/server/services/academic-mapping/assignments";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { EndAssignmentButton } from "@/components/academic-mapping/end-assignment-button";

export const dynamic = "force-dynamic";

export default async function FacultyMappingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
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

  function hrefFor(page: number) {
    const next = new URLSearchParams();
    next.set("page", String(page));
    next.set("pageSize", String(query.pageSize));
    next.set("status", query.status);
    if (query.programmeId) next.set("programmeId", query.programmeId);
    if (query.facultyProfileId) next.set("facultyProfileId", query.facultyProfileId);
    return `/academics/admin/mappings?${next.toString()}`;
  }

  return (
    <DashboardShell
      title="Faculty-class mappings"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="mappings"
    >
      <div className="space-y-4 text-sm">
        {!configured ? (
          <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
            <p className="font-semibold">Database is not configured</p>
            <p className="mt-1 text-muted-foreground">
              Faculty assignments are security data. Connect Supabase before creating them.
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
          <div className="space-y-1">
            <h2 className="academic-section-title">Active and historical assignments</h2>
            <p className="text-sm text-muted-foreground">
              Server-side filters. Ending an assignment keeps the history row.
            </p>
          </div>

          <form className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
            <select
              name="status"
              defaultValue={query.status}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ACTIVE">Active</option>
              <option value="ENDED">Ended</option>
              <option value="ALL">All</option>
            </select>
            <select
              name="programmeId"
              defaultValue={query.programmeId ?? ""}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All programmes</option>
              {options.programmes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <select
              name="facultyProfileId"
              defaultValue={query.facultyProfileId ?? ""}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All faculty</option>
              {options.faculty.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <Button type="submit" size="compact" variant="secondary">
              Apply
            </Button>
          </form>

          {configured && items.length === 0 && !loadError ? (
            <p className="py-6 text-sm text-muted-foreground">No faculty assignments match this filter.</p>
          ) : null}

          {items.length > 0 ? (
            <div className="academic-table-wrap scrollbar-hidden">
              <table className="academic-table min-w-[860px]">
                <thead>
                  <tr>
                    <th>Faculty</th>
                    <th>Subject</th>
                    <th>Class</th>
                    <th className="w-[110px]">Status</th>
                    <th className="academic-col-actions w-[140px]">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr key={String(row.id)}>
                      <td className="max-w-[180px] truncate">{String(row.faculty_label ?? "Faculty")}</td>
                      <td className="max-w-[180px] truncate">{nested(row.subjects, "name")}</td>
                      <td className="max-w-[280px] truncate">
                        {nested(row.programmes, "name")} / {nested(row.batches, "name")} /{" "}
                        {nested(row.sections, "name")}
                      </td>
                      <td>{String(row.status)}</td>
                      <td className="academic-col-actions">
                        {row.status === "ACTIVE" ? (
                          <EndAssignmentButton id={String(row.id)} />
                        ) : (
                          <span className="text-muted-foreground">History kept</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <AcademicPagination
            total={total}
            page={query.page}
            pageCount={pageCount}
            previousHref={hrefFor(Math.max(1, query.page - 1))}
            nextHref={hrefFor(query.page + 1)}
          />
        </div>

        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <h3 className="mb-1 text-base font-semibold">Create mapping</h3>
          <p className="mb-3 text-sm text-muted-foreground">
            Archived masters cannot be selected. Inactive faculty cannot receive new assignments.
          </p>
          <AssignmentForm options={options} />
        </div>
      </div>
    </DashboardShell>
  );
}

function nested(value: unknown, key: string) {
  if (value && typeof value === "object" && key in value) {
    return String((value as Record<string, unknown>)[key] ?? "—");
  }
  return "—";
}
