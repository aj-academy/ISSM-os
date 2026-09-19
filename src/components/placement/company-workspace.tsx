"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { CompanyForm } from "@/components/placement/company-form";
import {
  PlacementTable,
  PlacementTablePagination,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_ROW_ACTIONS_CELL,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
  PLACEMENT_TH,
  PLACEMENT_TH_LAST,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
} from "@/components/placement/placement-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  createPlacementCompanyAction,
  setPlacementCompanyStatusAction,
  updatePlacementCompanyAction,
  type PlacementCompanyActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_COMPANY_STATUS_LABELS,
  PLACEMENT_COMPANY_STATUSES,
  type PlacementCompanyStatus,
} from "@/types/placement";
import { ACADEMICS_PLACEMENT_COMPANIES } from "@/lib/placement/paths";

type Row = Record<string, string | number | null>;

export function CompanyWorkspace({
  rows,
  total,
  page,
  pageSize,
  search,
  status,
  configured,
  loadError,
  basePath = ACADEMICS_PLACEMENT_COMPANIES,
}: {
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  configured: boolean;
  loadError?: string;
  basePath?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editing, setEditing] = useState<Row | null>(null);
  const action = mode === "edit" ? updatePlacementCompanyAction : createPlacementCompanyAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementCompanyActionResult | null, formData: FormData) => action(formData),
    null,
  );

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  function hrefFor(next: { page?: number; search?: string; status?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? status);
    return `${basePath}?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Company Master is ready in code. Connect a development Supabase project and apply the
              Placement Company Master migration before entering data.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load companies</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-lg">Employer list</CardTitle>
            <CardDescription>Search and filter employers for this institution.</CardDescription>
          </div>
          {configured ? (
            <Button
              onClick={() => {
                setEditing(null);
                setMode("create");
              }}
            >
              Add company
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              router.push(
                hrefFor({
                  page: 1,
                  search: String(form.get("search") ?? ""),
                  status: String(form.get("status") ?? "ACTIVE"),
                }),
              );
            }}
          >
            <Input
              name="search"
              defaultValue={search}
              placeholder="Search company name or code"
            />
            <select
              name="status"
              defaultValue={status}
              className={PLACEMENT_FILTER_SELECT}
            >
              {PLACEMENT_COMPANY_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {PLACEMENT_COMPANY_STATUS_LABELS[item]}
                </option>
              ))}
              <option value="ALL">All</option>
            </select>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>

          {configured && rows.length === 0 && !loadError && !search && status === "ACTIVE" ? (
            <p className="text-sm text-muted-foreground">No companies added yet.</p>
          ) : null}
          {configured && rows.length === 0 && !loadError && (search || status !== "ACTIVE") ? (
            <p className="text-sm text-muted-foreground">No records match this filter.</p>
          ) : null}

          {rows.length > 0 ? (
            <PlacementTable minWidth={720}>
              <thead>
                <tr className={PLACEMENT_TR_HEAD}>
                  <th className={PLACEMENT_TH}>Code</th>
                  <th className={PLACEMENT_TH}>Name</th>
                  <th className={PLACEMENT_TH}>Industry</th>
                  <th className={PLACEMENT_TH}>Website</th>
                  <th className={PLACEMENT_TH}>Status</th>
                  <th className={PLACEMENT_TH_LAST}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={String(row.id)} className={PLACEMENT_TR_BODY}>
                    <td className={PLACEMENT_TD}>{String(row.company_code)}</td>
                    <td className={PLACEMENT_TD}>{String(row.company_name)}</td>
                    <td className={PLACEMENT_TD}>{row.industry ? String(row.industry) : "—"}</td>
                    <td className={PLACEMENT_TD}>
                      {row.website ? (
                        <a
                          href={String(row.website)}
                          className="text-primary underline-offset-4 hover:underline"
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={PLACEMENT_TD}>
                      {PLACEMENT_COMPANY_STATUS_LABELS[String(row.status) as PlacementCompanyStatus] ??
                        String(row.status)}
                    </td>
                    <td className={PLACEMENT_TD_LAST}>
                      <div className={PLACEMENT_ROW_ACTIONS_CELL}>
                        <Button
                          size="sm"
                          variant="outline"
                          className={PLACEMENT_ROW_ACTION}
                          onClick={() => {
                            setEditing(row);
                            setMode("edit");
                          }}
                        >
                          Edit
                        </Button>
                        <StatusButton id={String(row.id)} current={String(row.status)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </PlacementTable>
          ) : null}

          <PlacementTablePagination
            total={total}
            page={page}
            pageCount={pageCount}
            prevHref={hrefFor({ page: Math.max(1, page - 1) })}
            nextHref={hrefFor({ page: page + 1 })}
          />
        </CardContent>
      </Card>

      {mode !== "list" ? (
        <Card>
          <CardHeader>
            <CardTitle>{mode === "edit" ? "Edit company" : "Create company"}</CardTitle>
            <CardDescription>
              Duplicate codes and names are blocked by the database. Companies are deactivated, not
              deleted.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={formAction} className="space-y-4">
              {editing?.id ? <input type="hidden" name="id" value={String(editing.id)} /> : null}
              <CompanyForm defaults={companyDefaults(editing)} result={result} pending={pending} />
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function StatusButton({ id, current }: { id: string; current: string }) {
  const nextStatus = current === "ACTIVE" ? "INACTIVE" : "ACTIVE";
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementCompanyActionResult | null, formData: FormData) =>
      setPlacementCompanyStatusAction(formData),
    null,
  );

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (
          nextStatus === "INACTIVE" &&
          !window.confirm("Deactivate this company? History will be kept.")
        ) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={nextStatus} />
      <Button
        size="sm"
        variant="ghost"
        type="submit"
        className={PLACEMENT_ROW_ACTION}
        disabled={pending}
      >
        {pending ? "Working..." : nextStatus === "INACTIVE" ? "Deactivate" : "Activate"}
      </Button>
      {result && !result.ok ? <p className="mt-1 text-xs text-destructive">{result.message}</p> : null}
    </form>
  );
}

function companyDefaults(row: Row | null) {
  if (!row) return undefined;
  return {
    companyCode: String(row.company_code ?? ""),
    companyName: String(row.company_name ?? ""),
    industry: String(row.industry ?? ""),
    website: String(row.website ?? ""),
    status: String(row.status ?? "ACTIVE"),
    contactPersonName: String(row.contact_person_name ?? ""),
    contactPersonEmail: String(row.contact_person_email ?? ""),
    contactPersonMobile: String(row.contact_person_mobile ?? ""),
    internalNotes: String(row.internal_notes ?? ""),
  };
}
