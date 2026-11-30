"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Globe, Mail, Pencil, Plus, Search } from "lucide-react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { CompanyForm } from "@/components/placement/company-form";
import {
  PlacementConfirmActionButton,
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import { PlacementCompanyStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementPageHeader,
  PlacementStaffSurface,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_ROW_ACTIONS_CELL,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
} from "@/components/placement/placement-table";
import { Button } from "@/components/ui/button";
import {
  createPlacementCompanyAction,
  setPlacementCompanyStatusAction,
  updatePlacementCompanyAction,
  type PlacementCompanyActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_COMPANY_STATUS_LABELS,
  PLACEMENT_COMPANY_STATUSES,
} from "@/types/placement";
import { companyContactActions } from "@/lib/placement/company-contact";
import { placementReadableLabel } from "@/lib/placement/display-label";
import { ACADEMICS_PLACEMENT_COMPANIES } from "@/lib/placement/paths";

type Row = Record<string, string | number | null>;

export function CompanyWorkspace({
  rows,
  total,
  page,
  pageSize,
  search,
  sort,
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
  sort: IssmDataTableSortState;
  status: string;
  configured: boolean;
  loadError?: string;
  basePath?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [modal, setModal] = useState<{ mode: "create" } | { mode: "edit"; row: Row } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const statusFilterOptions = PLACEMENT_COMPANY_STATUSES.map((item) => ({
    value: item,
    label: PLACEMENT_COMPANY_STATUS_LABELS[item],
  }));
  const columns = useMemo<IssmDataTableColumn<Row>[]>(
    () => [
      {
        key: "company_name",
        label: "Company",
        getValue: (row) => String(row.company_name ?? ""),
      },
      {
        key: "company_code",
        label: "Code",
        getValue: (row) => String(row.company_code ?? ""),
      },
      {
        key: "industry",
        label: "Industry",
        getValue: (row) => (row.industry ? String(row.industry) : ""),
      },
      {
        key: "status",
        label: "Status",
        getValue: (row) => String(row.status ?? ""),
      },
      {
        key: "contact",
        label: "Contact",
        sortable: false,
        getValue: (row) =>
          [row.contact_person_email, row.contact_person_mobile, row.website].filter(Boolean).join(" "),
      },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
      },
    ],
    [],
  );

  function applyQuery(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
    status?: string;
  }) {
    const params = new URLSearchParams();
    if (next.page > 1) params.set("page", String(next.page));
    if (next.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(next.pageSize));
    const term = next.search.trim();
    if (term) params.set("search", term);
    const nextStatus = next.status ?? status;
    if (nextStatus && nextStatus !== "ACTIVE") params.set("status", nextStatus);
    if (next.sort) {
      params.set("sortKey", next.sort.key);
      params.set("sortDirection", next.sort.direction);
    }
    const qs = params.toString();
    startTransition(() => {
      router.replace(qs ? `${basePath}?${qs}` : basePath, { scroll: false });
    });
  }

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const run = () => applyQuery({ ...query, status });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
  }

  return (
    <div className="space-y-6">
      {!configured ? (
        <PlacementEmptyState
          icon={Building2}
          title="Database is not configured"
          description="Connect a development Supabase project and apply the Placement Company Master migration before entering data."
        />
      ) : null}

      {configured && loadError ? (
        <PlacementEmptyState
          icon={Building2}
          title="Unable to load companies"
          description={loadError}
        />
      ) : null}

      <PlacementStaffSurface className="space-y-4">
        <PlacementPageHeader
          title="Companies"
          description={configured ? `${total} total` : undefined}
          actions={
            configured ? (
              <Button
                onClick={() => {
                  setNotice(null);
                  setModal({ mode: "create" });
                }}
              >
                <Plus className="h-4 w-4" aria-hidden />
                Add Company
              </Button>
            ) : null
          }
        />
        {notice ? <PlacementFeedback ok message={notice} /> : null}
        <PlacementToolbar>
          <label className="text-sm">
            <span className="sr-only">Status</span>
            <select
              className={PLACEMENT_FILTER_SELECT}
              value={status}
              aria-label="Status"
              onChange={(event) =>
                applyQuery({ page: 1, pageSize, search, sort, status: event.target.value })
              }
            >
              {statusFilterOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </PlacementToolbar>

        {configured && rows.length === 0 && !loadError && !search && status === "ACTIVE" ? (
          <PlacementEmptyState
            icon={Building2}
            title="No companies yet"
            description="Add a company to start creating hiring requirements."
            action={
              <Button
                size="sm"
                onClick={() => {
                  setNotice(null);
                  setModal({ mode: "create" });
                }}
              >
                <Plus className="h-4 w-4" aria-hidden />
                Add Company
              </Button>
            }
          />
        ) : null}
        {configured && rows.length === 0 && !loadError && (search || status !== "ACTIVE") ? (
          <PlacementEmptyState
            icon={Search}
            title="No matching companies"
            description="Try a different search or status filter."
          />
        ) : null}

        {configured && !loadError && (rows.length > 0 || search || status !== "ACTIVE") ? (
          <div className="issm-placements-directory">
            <IssmDataTable
              tableId="placement-companies"
              mode="server"
              rows={rows}
              columns={columns}
              getRowKey={(row) => String(row.id)}
              serverTotal={total}
              serverPage={page}
              serverPageSize={pageSize}
              serverSearch={search}
              serverSort={sort}
              onServerQueryChange={onServerQueryChange}
              loading={pending}
              emptyMessage="No matching companies"
              tableClassName="min-w-[720px]"
              renderRow={(row) => (
                <>
                  <td className={PLACEMENT_TD}>
                    <Link
                      href={`${basePath}/${String(row.id)}`}
                      className="text-sm font-semibold text-[#102A43] underline-offset-4 hover:underline"
                    >
                      {placementReadableLabel(String(row.company_name))}
                    </Link>
                  </td>
                  <td className={`${PLACEMENT_TD} text-[var(--issm-muted)]`}>
                    {String(row.company_code)}
                  </td>
                  <td className={PLACEMENT_TD}>{row.industry ? String(row.industry) : "—"}</td>
                  <td className={PLACEMENT_TD}>
                    <PlacementCompanyStatusBadge status={String(row.status)} />
                  </td>
                  <td
                    className={PLACEMENT_TD}
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <CompanyContactActions
                      mobile={row.contact_person_mobile ? String(row.contact_person_mobile) : null}
                      email={row.contact_person_email ? String(row.contact_person_email) : null}
                      website={row.website ? String(row.website) : null}
                    />
                  </td>
                  <td
                    className={PLACEMENT_TD_LAST}
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <div className={PLACEMENT_ROW_ACTIONS_CELL}>
                      <Button
                        size="sm"
                        variant="outline"
                        className={PLACEMENT_ROW_ACTION}
                        title="Edit"
                        aria-label={`Edit ${String(row.company_name ?? "company")}`}
                        data-record-id={String(row.id)}
                        onClick={(event) => {
                          event.stopPropagation();
                          setNotice(null);
                          setModal({ mode: "edit", row });
                        }}
                      >
                        <Pencil className="h-4 w-4" aria-hidden />
                      </Button>
                      <StatusButton
                        id={String(row.id)}
                        name={placementReadableLabel(String(row.company_name ?? "company"))}
                        current={String(row.status)}
                      />
                    </div>
                  </td>
                </>
              )}
            />
          </div>
        ) : null}
      </PlacementStaffSurface>

      {modal ? (
        <CompanyFormModal
          mode={modal.mode}
          row={modal.mode === "edit" ? modal.row : null}
          onClose={() => setModal(null)}
          onSuccess={(message) => {
            setNotice(message);
            setModal(null);
          }}
        />
      ) : null}
    </div>
  );
}

function CompanyFormModal({
  mode,
  row,
  onClose,
  onSuccess,
}: {
  mode: "create" | "edit";
  row: Row | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const action = mode === "edit" ? updatePlacementCompanyAction : createPlacementCompanyAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementCompanyActionResult | null, formData: FormData) => action(formData),
    null,
  );
  useActionResultToast(result);

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title={mode === "edit" ? "Edit company" : "Add Company"}
      size="lg"
      onClose={onClose}
    >
      <form data-issm-confirm="update" action={formAction} className="space-y-4">
        {row?.id ? <input type="hidden" name="id" value={String(row.id)} /> : null}
        <CompanyForm defaults={companyDefaults(row)} result={result} />
        <PlacementModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving..." : mode === "edit" ? "Save" : "Add Company"}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}

function StatusButton({ id, name, current }: { id: string; name: string; current: string }) {
  if (current === "ACTIVE") {
    return (
      <PlacementConfirmActionButton
        label={`Deactivate ${name}`}
        triggerContent="Deactivate"
        title="Deactivate company"
        message={`Deactivate ${name}? Drives, offers, and history stay on record. The company can be reactivated later.`}
        fields={{ id, status: "INACTIVE" }}
        recordId={id}
        action={setPlacementCompanyStatusAction}
        submitLabel="Deactivate"
        destructive
        triggerVariant="ghost"
        triggerClassName={`${PLACEMENT_ROW_ACTION} text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/10`}
      />
    );
  }
  return <ActivateButton id={id} />;
}

function ActivateButton({ id }: { id: string }) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementCompanyActionResult | null, formData: FormData) =>
      setPlacementCompanyStatusAction(formData),
    null,
  );
  useActionResultToast(result);

  return (
    <form data-issm-confirm="save" action={formAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value="ACTIVE" />
      <Button
        size="sm"
        variant="ghost"
        type="submit"
        className={PLACEMENT_ROW_ACTION}
        disabled={pending}
       loading={pending} loadingLabel="Working...">
        Activate
      </Button>
      {result && !result.ok ? <p className="mt-1 text-xs text-destructive">{result.message}</p> : null}
    </form>
  );
}

const CONTACT_ACTION =
  "inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--issm-navy)] hover:bg-[var(--issm-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]";

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path
        fill="#25D366"
        d="M20.5 3.5A11 11 0 0 0 2.1 16.8L1 22.5l5.8-1.1A11 11 0 0 0 20.5 3.5Zm-8.5 17a9.1 9.1 0 0 1-4.6-1.3l-.3-.2-3.4.7.7-3.3-.2-.3A9.1 9.1 0 1 1 12 20.5Zm5-6.8c-.3-.1-1.6-.8-1.8-.9s-.4-.1-.6.1-.7.9-.8 1-.3.2-.6.1a7.4 7.4 0 0 1-2.2-1.4 8.2 8.2 0 0 1-1.5-1.9c-.2-.3 0-.4.1-.6l.4-.5.2-.3a.5.5 0 0 0 0-.5c0-.1-.6-1.4-.8-1.9s-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4 15 15 0 0 0 1.5.6 3.6 3.6 0 0 0 1.7.1 2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.3-.2-.6-.3Z"
      />
    </svg>
  );
}

function CompanyContactActions({
  mobile,
  email,
  website,
}: {
  mobile: string | null;
  email: string | null;
  website: string | null;
}) {
  const actions = companyContactActions({ email, mobile, website });
  if (!actions.email && !actions.whatsApp && !actions.website) {
    return <span className="text-[var(--issm-muted)]">—</span>;
  }

  return (
    <div className="flex items-center gap-0.5">
      {actions.email ? (
        <a
          href={actions.email.href}
          className={CONTACT_ACTION}
          title={actions.email.label}
          aria-label={actions.email.label}
        >
          <Mail className="h-4 w-4" aria-hidden />
        </a>
      ) : null}
      {actions.whatsApp ? (
        <a
          href={actions.whatsApp.href}
          className={CONTACT_ACTION}
          target="_blank"
          rel="noopener noreferrer"
          title={actions.whatsApp.label}
          aria-label={actions.whatsApp.label}
        >
          <WhatsAppIcon />
        </a>
      ) : null}
      {actions.website ? (
        <a
          href={actions.website.href}
          className={CONTACT_ACTION}
          target="_blank"
          rel="noopener noreferrer"
          title={actions.website.label}
          aria-label={actions.website.label}
        >
          <Globe className="h-4 w-4" aria-hidden />
        </a>
      ) : null}
    </div>
  );
}

function companyDefaults(row: Row | null) {
  if (!row) return undefined;
  return {
    companyCode: String(row.company_code ?? ""),
    companyName: String(row.company_name ?? ""),
    industry: String(row.industry ?? ""),
    website: String(row.website ?? ""),
    companyAddress: String(row.company_address ?? ""),
    status: String(row.status ?? "ACTIVE"),
    contactPersonName: String(row.contact_person_name ?? ""),
    contactPersonRole: String(row.contact_person_role ?? ""),
    contactPersonEmail: String(row.contact_person_email ?? ""),
    contactPersonMobile: String(row.contact_person_mobile ?? ""),
    internalNotes: String(row.internal_notes ?? ""),
  };
}
