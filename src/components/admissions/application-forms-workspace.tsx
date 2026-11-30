"use client";

import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useActionState, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SetupStatusMoreMenu } from "@/components/admissions/setup-status-more-menu";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsModal,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  archiveFormAction,
  createFormAction,
  duplicateFormAction,
  ensurePublicLinkAction,
  publishFormAction,
  restoreFormAction,
  unpublishFormAction,
  type AdmissionsFormActionResult,
} from "@/server/actions/admissions-application-forms";
import type { AdmissionFormListItem, AdmissionFormStatus } from "@/server/services/admissions/application-forms";

const BASE = "/admissions/applications/forms";

const STATUS_FILTERS = [
  { value: "OPEN", label: "Active" },
  { value: "ALL", label: "All" },
  { value: "DRAFT", label: "Draft" },
  { value: "PUBLISHED", label: "Published" },
  { value: "UNPUBLISHED", label: "Unpublished" },
  { value: "ARCHIVED", label: "Archived" },
] as const;

function formatUpdated(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toISOString().slice(0, 10);
}

export function AdmissionsApplicationFormsWorkspace({
  forms,
  institutionId,
  canManage,
  configured,
  loadError,
}: {
  forms: AdmissionFormListItem[];
  institutionId: string;
  canManage: boolean;
  configured: boolean;
  loadError?: string;
}) {
  const router = useRouter();
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]["value"]>("OPEN");
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [duplicateTarget, setDuplicateTarget] = useState<AdmissionFormListItem | null>(null);
  const [duplicateCode, setDuplicateCode] = useState("");

  const [createResult, createAction, createPending] = useActionState(
    async (_prev: AdmissionsFormActionResult | null, formData: FormData) => {
      const result = await createFormAction(formData);
      if (result.ok && result.id) router.push(`${BASE}/${result.id}`);
      return result;
    },
    null,
  );
  useActionResultToast(createResult);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return forms.filter((form) => {
      if (status === "OPEN" && form.status === "ARCHIVED") return false;
      if (status !== "OPEN" && status !== "ALL" && form.status !== status) return false;
      if (!term) return true;
      return form.title.toLowerCase().includes(term) || form.code.toLowerCase().includes(term);
    });
  }, [forms, search, status]);

  function run(action: (formData: FormData) => Promise<AdmissionsFormActionResult>, formId: string, extra?: Record<string, string>) {
    const formData = new FormData();
    formData.set("formId", formId);
    formData.set("institutionId", institutionId);
    for (const [key, value] of Object.entries(extra ?? {})) formData.set(key, value);
    startTransition(async () => {
      const result = await action(formData);
      setNotice(result.ok ? result.message : result.message);
      if (result.ok) router.refresh();
    });
  }

  async function copyPublicLink(form: AdmissionFormListItem) {
    const formData = new FormData();
    formData.set("formId", form.id);
    formData.set("institutionId", institutionId);
    const result = await ensurePublicLinkAction(formData);
    if (!result.ok || !result.slug) {
      setNotice(result.message);
      return;
    }
    const url = `${window.location.origin}/forms/${result.slug}`;
    await navigator.clipboard.writeText(url);
    setNotice("Public link copied.");
  }

  function menuActions(form: AdmissionFormListItem) {
    const actions: Array<{ key: string; label: string; onSelect: () => void }> = [
      { key: "open", label: "Open / Edit", onSelect: () => router.push(`${BASE}/${form.id}`) },
      {
        key: "duplicate",
        label: "Duplicate",
        onSelect: () => {
          setDuplicateCode(`${form.code}-COPY`);
          setDuplicateTarget(form);
        },
      },
    ];
    if (form.status === "PUBLISHED") {
      actions.push({ key: "copy", label: "Copy public link", onSelect: () => void copyPublicLink(form) });
      actions.push({ key: "unpublish", label: "Unpublish", onSelect: () => run(unpublishFormAction, form.id) });
    } else if (form.status !== "ARCHIVED") {
      actions.push({ key: "publish", label: "Publish", onSelect: () => run(publishFormAction, form.id) });
    }
    if (form.status === "ARCHIVED") {
      actions.push({ key: "restore", label: "Restore", onSelect: () => run(restoreFormAction, form.id) });
    } else {
      actions.push({ key: "archive", label: "Archive", onSelect: () => run(archiveFormAction, form.id) });
    }
    return actions;
  }

  return (
    <div className="max-w-full min-w-0 space-y-3 overflow-x-hidden pb-[env(safe-area-inset-bottom)]">
      <AdmissionsPageHeader
        title="Application Forms"
        size="compact"
        actions={
          canManage ? (
            <Button type="button" size="sm" onClick={() => setShowCreate((open) => !open)}>
              {showCreate ? "Close" : "Create Form"}
            </Button>
          ) : undefined
        }
      />

      {!configured ? (
        <AdmissionsErrorState title="Database is not configured" description="Connect Supabase before managing forms." />
      ) : null}
      {loadError ? <AdmissionsErrorState title="Unable to load forms" description={loadError} /> : null}
      {notice ? <p className="m-0 text-[12px] text-[var(--issm-muted)]">{notice}</p> : null}

      {showCreate && canManage ? (
        <AdmissionsSectionCard title="Create form" description="Starts as a draft.">
          <form data-issm-confirm="save" action={createAction} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            <AdmissionsField id="code" label="Code" required>
              <Input id="code" name="code" required placeholder="UG-APP-2026" />
            </AdmissionsField>
            <AdmissionsField id="title" label="Title" required>
              <Input id="title" name="title" required placeholder="Undergraduate application" />
            </AdmissionsField>
            <AdmissionsField id="formType" label="Type" required>
              <select id="formType" name="formType" className={admissionsControlClassName} defaultValue="APPLICATION">
                <option value="APPLICATION">APPLICATION</option>
                <option value="ENQUIRY">ENQUIRY</option>
                <option value="CUSTOM">CUSTOM</option>
              </select>
            </AdmissionsField>
            <AdmissionsField id="description" label="Description">
              <Input id="description" name="description" placeholder="Optional" />
            </AdmissionsField>
            {createResult && !createResult.ok ? (
              <p className="m-0 text-sm text-red-700 md:col-span-2" role="alert">
                {createResult.message}
              </p>
            ) : null}
            <div className="md:col-span-2">
              <Button type="submit" size="sm" disabled={createPending} loading={createPending} loadingLabel="Creating…">
                Create draft
              </Button>
            </div>
          </form>
        </AdmissionsSectionCard>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search title or code"
          aria-label="Search forms"
          className="h-9 sm:max-w-xs"
        />
        <select
          aria-label="Status filter"
          value={status}
          onChange={(event) =>
            setStatus(event.target.value as (typeof STATUS_FILTERS)[number]["value"])
          }
          className={`${admissionsControlClassName} h-9 sm:max-w-[12rem]`}
        >
          {STATUS_FILTERS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {visible.length === 0 ? (
        <AdmissionsEmptyState title="No forms" description="No forms match this search or status." />
      ) : (
        <>
          <div className="hidden md:block">
            <AdmissionsDataTable stickyHeader>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Code</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Submissions</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((form) => (
                  <tr key={form.id}>
                    <td className="font-semibold">
                      <Link href={`${BASE}/${form.id}`} className="text-[var(--issm-ink)] no-underline">
                        {form.title}
                      </Link>
                    </td>
                    <td className="font-mono text-[11px]">{form.code}</td>
                    <td className="text-[11px]">{form.form_type}</td>
                    <td>
                      <AdmissionsStatusBadge label={form.status} />
                    </td>
                    <td className="tabular-nums">{form.submissionCount ?? "—"}</td>
                    <td className="text-[12px]">{formatUpdated(form.updated_at)}</td>
                    <td>
                      {canManage ? (
                        <SetupStatusMoreMenu label={`Actions for ${form.title}`} actions={menuActions(form)} />
                      ) : (
                        <Button asChild size="sm" variant="outline">
                          <Link href={`${BASE}/${form.id}`}>Open</Link>
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </AdmissionsDataTable>
          </div>
          <ul className="m-0 grid gap-2 p-0 md:hidden">
            {visible.map((form) => (
              <li key={form.id} className="list-none rounded-lg border border-[var(--issm-line)] p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="m-0 truncate font-semibold">{form.title}</p>
                    <p className="m-0 font-mono text-[11px] text-[var(--issm-muted)]">{form.code}</p>
                  </div>
                  {canManage ? <SetupStatusMoreMenu label={`Actions for ${form.title}`} actions={menuActions(form)} /> : null}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
                  <AdmissionsStatusBadge label={form.status as AdmissionFormStatus} />
                  <span>{form.form_type}</span>
                  <span>{form.submissionCount ?? 0} submissions</span>
                  <span>{formatUpdated(form.updated_at)}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <AdmissionsModal
        open={Boolean(duplicateTarget)}
        onClose={() => setDuplicateTarget(null)}
        title="Duplicate form"
        description="Copies the form structure into a new draft. Submissions and the public link are not copied."
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDuplicateTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={pending || !duplicateTarget || !duplicateCode.trim()}
              onClick={() => {
                if (!duplicateTarget) return;
                const id = duplicateTarget.id;
                const code = duplicateCode.trim();
                setDuplicateTarget(null);
                run(duplicateFormAction, id, { code, title: `${duplicateTarget.title} (copy)` });
              }}
            >
              Create draft copy
            </Button>
          </div>
        }
      >
        <AdmissionsField id="duplicate-code" label="New form code" required>
          <Input id="duplicate-code" value={duplicateCode} onChange={(event) => setDuplicateCode(event.target.value)} />
        </AdmissionsField>
      </AdmissionsModal>
    </div>
  );
}
