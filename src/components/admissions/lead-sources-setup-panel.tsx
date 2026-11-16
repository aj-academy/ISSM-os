"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import {
  ADMISSION_LEAD_SOURCE_CATEGORIES,
  ADMISSION_LEAD_SOURCE_CATEGORY_LABELS,
  type AdmissionLeadSourceRow,
} from "@/lib/admissions/lead-source-catalogue";
import {
  createLeadSourceAction,
  setLeadSourceActiveAction,
  updateLeadSourceAction,
  type AdmissionsLeadSourcesActionResult,
} from "@/server/actions/admissions-lead-sources";

export function AdmissionsLeadSourcesSetupPanel({
  sources,
  canManageLeadSources,
  institutionId,
}: {
  sources: AdmissionLeadSourceRow[];
  canManageLeadSources: boolean;
  institutionId: string;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdmissionLeadSourceRow | null>(null);

  const [createResult, createAction, createPending] = useActionState(
    async (_prev: AdmissionsLeadSourcesActionResult | null, formData: FormData) => {
      const result = editing
        ? await updateLeadSourceAction(formData)
        : await createLeadSourceAction(formData);
      if (result.ok) {
        setModalOpen(false);
        setEditing(null);
      }
      return result;
    },
    null,
  );
  useActionResultToast(createResult);

  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: AdmissionsLeadSourcesActionResult | null, formData: FormData) =>
      setLeadSourceActiveAction(formData),
    null,
  );
  useActionResultToast(statusResult);

  return (
    <AdmissionsSectionCard
      title="Lead Sources"
      description="Authorised sources for New Lead and Import."
      actions={
        canManageLeadSources ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            + Add Source
          </Button>
        ) : null
      }
    >
      <div className="space-y-4">
        {!canManageLeadSources ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            Only Global Super Admin or Admissions Admin can create or edit the source catalogue.
            Staff can still select active sources when capturing leads.
          </p>
        ) : null}

        {statusResult && !statusResult.ok ? (
          <AdmissionsErrorState description={statusResult.message} />
        ) : null}

        {sources.length === 0 ? (
          <AdmissionsEmptyState
            title="No lead sources"
            description="Add authorised sources before capturing or importing leads."
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Source</th>
                <th className="px-2 py-2 font-semibold">Category</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="hidden px-2 py-2 font-semibold md:table-cell">Code</th>
                {canManageLeadSources ? (
                  <th className="px-2 py-2 font-semibold">Actions</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {sources.map((source) => (
                <tr key={source.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3">
                    <p className="m-0 font-semibold text-[var(--issm-ink)]">{source.name}</p>
                    {source.is_system ? (
                      <p className="m-0 text-[11px] text-[var(--issm-muted)]">System</p>
                    ) : null}
                  </td>
                  <td className="px-2 py-3">
                    {ADMISSION_LEAD_SOURCE_CATEGORY_LABELS[
                      source.category as keyof typeof ADMISSION_LEAD_SOURCE_CATEGORY_LABELS
                    ] ?? source.category}
                  </td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge
                      label={source.is_active ? "Active" : "Inactive"}
                      tone={source.is_active ? "success" : "neutral"}
                    />
                  </td>
                  <td className="hidden px-2 py-3 font-mono text-xs md:table-cell">
                    {source.code}
                  </td>
                  {canManageLeadSources ? (
                    <td className="px-2 py-3">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditing(source);
                            setModalOpen(true);
                          }}
                        >
                          Edit
                        </Button>
                        <form data-issm-confirm="delete" action={statusAction}>
                          <input type="hidden" name="id" value={source.id} />
                          <input
                            type="hidden"
                            name="isActive"
                            value={source.is_active ? "false" : "true"}
                          />
                          <Button type="submit" size="sm" variant="ghost" disabled={statusPending}>
                            {source.is_active ? "Deactivate" : "Activate"}
                          </Button>
                        </form>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </div>

      <AdmissionsModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        title={editing ? "Edit Lead Source" : "Add Lead Source"}
        description="Sources appear in New Lead and Import selectors when active."
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setModalOpen(false);
                setEditing(null);
              }}
              disabled={createPending}
            >
              Cancel
            </Button>
            <Button type="submit" form="lead-source-form" size="sm" disabled={createPending}>
              {createPending ? "Saving…" : editing ? "Save changes" : "Create source"}
            </Button>
          </>
        }
      >
        <form data-issm-confirm="save" id="lead-source-form" action={createAction} className="space-y-3">
          <input type="hidden" name="institutionId" value={institutionId} />
          {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
          <AdmissionsField id="name" label="Source name" required>
            <Input
              id="name"
              name="name"
              required
              defaultValue={editing?.name ?? ""}
              placeholder="e.g. Vendor Alpha"
            />
          </AdmissionsField>
          <AdmissionsField id="category" label="Category" required>
            <select
              id="category"
              name="category"
              required
              className={admissionsControlClassName}
              defaultValue={editing?.category ?? "VENDOR"}
            >
              {ADMISSION_LEAD_SOURCE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {ADMISSION_LEAD_SOURCE_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </AdmissionsField>
          <AdmissionsField
            id="code"
            label="Code"
            help="Optional. Auto-generated from the name when blank."
          >
            <Input
              id="code"
              name="code"
              defaultValue={editing?.code ?? ""}
              placeholder="VENDOR_ALPHA"
              disabled={Boolean(editing?.is_system)}
            />
          </AdmissionsField>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="isActive"
              value="true"
              defaultChecked={editing?.is_active ?? true}
            />
            Active (available for New Lead / Import)
          </label>
          {createResult && !createResult.ok ? (
            <AdmissionsErrorState description={createResult.message} />
          ) : null}
        </form>
      </AdmissionsModal>
    </AdmissionsSectionCard>
  );
}
