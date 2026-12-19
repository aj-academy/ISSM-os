"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { Input } from "@/components/ui/input";
import {
  createDocumentRequirementAction,
  createDocumentTypeAction,
  setDocumentRequirementStatusAction,
  setDocumentTypeStatusAction,
  updateDocumentTypeAction,
  type AdmissionsDocumentsActionResult,
} from "@/server/actions/admissions-documents";
import {
  ADMISSION_DEFAULT_ALLOWED_MIME_TYPES,
  ADMISSION_DEFAULT_MAX_FILE_SIZE_MB,
  ADMISSION_DOCUMENT_CATEGORIES,
  ADMISSION_DOCUMENT_CATEGORY_LABELS,
  ADMISSION_DOCUMENT_REQUIREMENT_LEVELS,
  type AdmissionDocumentRequirementListItem,
  type AdmissionDocumentType,
  type AdmissionProgramOfferingListItem,
} from "@/types/admissions";

export function DocumentsSetupPanel({
  documentTypes,
  requirements,
  offerings,
  selectedOfferingId,
  institutionId,
}: {
  documentTypes: AdmissionDocumentType[];
  requirements: AdmissionDocumentRequirementListItem[];
  offerings: AdmissionProgramOfferingListItem[];
  selectedOfferingId: string;
  institutionId: string;
}) {
  const router = useRouter();
  const [editingType, setEditingType] = useState<AdmissionDocumentType | null>(null);

  const [typeResult, typeAction, typePending] = useActionState(
    async (_prev: AdmissionsDocumentsActionResult | null, formData: FormData) => {
      const result = editingType
        ? await updateDocumentTypeAction(formData)
        : await createDocumentTypeAction(formData);
      if (result.ok) {
        setEditingType(null);
        router.refresh();
      }
      return result;
    },
    null,
  );
  useActionResultToast(typeResult);

  const [reqResult, reqAction, reqPending] = useActionState(
    async (_prev: AdmissionsDocumentsActionResult | null, formData: FormData) => {
      const result = await createDocumentRequirementAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(reqResult);

  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: AdmissionsDocumentsActionResult | null, formData: FormData) => {
      const kind = String(formData.get("kind") ?? "");
      const result =
        kind === "requirement"
          ? await setDocumentRequirementStatusAction(formData)
          : await setDocumentTypeStatusAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(statusResult);

  const activeTypes = documentTypes.filter((row) => row.status === "ACTIVE");
  const selectedOffering =
    offerings.find((offering) => offering.id === selectedOfferingId) ?? null;

  return (
    <div className="space-y-6">
      <AdmissionsSectionCard title="Document types" description="Institution catalogue for offering requirements.">
          <div className="space-y-4">
          <form data-issm-confirm="save" action={typeAction} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="institutionId" value={institutionId} />
            {editingType ? <input type="hidden" name="id" value={editingType.id} /> : null}
            <label className="text-xs font-semibold uppercase">
              Code
              <Input
                name="code"
                required
                defaultValue={editingType?.code ?? ""}
                className="mt-1"
              />
            </label>
            <label className="text-xs font-semibold uppercase">
              Name
              <Input
                name="name"
                required
                defaultValue={editingType?.name ?? ""}
                className="mt-1"
              />
            </label>
            <label className="text-xs font-semibold uppercase md:col-span-2">
              Description
              <Input
                name="description"
                defaultValue={editingType?.description ?? ""}
                className="mt-1"
              />
            </label>
            <label className="text-xs font-semibold uppercase">
              Category
              <select
                name="category"
                required
                defaultValue={editingType?.category ?? "IDENTITY"}
                className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              >
                {ADMISSION_DOCUMENT_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {ADMISSION_DOCUMENT_CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold uppercase">
              Max size (MB)
              <Input
                name="maxFileSizeMb"
                type="number"
                min={1}
                max={25}
                required
                defaultValue={editingType?.max_file_size_mb ?? ADMISSION_DEFAULT_MAX_FILE_SIZE_MB}
                className="mt-1"
              />
            </label>
            <label className="text-xs font-semibold uppercase md:col-span-2">
              Allowed MIME types (comma-separated)
              <Input
                name="allowedMimeTypes"
                defaultValue={(
                  editingType?.allowed_mime_types ?? [...ADMISSION_DEFAULT_ALLOWED_MIME_TYPES]
                ).join(",")}
                className="mt-1"
              />
            </label>
            {typeResult && !typeResult.ok ? (
              <p className="text-sm text-red-700 md:col-span-2" role="alert">
                {typeResult.message}
              </p>
            ) : null}
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit" disabled={typePending}>
                {typePending
                  ? "Saving…"
                  : editingType
                    ? "Update document type"
                    : "Create document type"}
              </Button>
              {editingType ? (
                <Button type="button" variant="outline" onClick={() => setEditingType(null)}>
                  Cancel edit
                </Button>
              ) : null}
            </div>
          </form>

          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {documentTypes.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div>
                  <p className="font-semibold">
                    {row.name}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">{row.code}</span>
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {ADMISSION_DOCUMENT_CATEGORY_LABELS[row.category]} · {row.status} · max{" "}
                    {row.max_file_size_mb} MB
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => setEditingType(row)}>
                    Edit
                  </Button>
                  <form data-issm-confirm="delete" action={statusAction}>
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="kind" value="type" />
                    <input
                      type="hidden"
                      name="status"
                      value={row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                    />
                    <Button type="submit" variant="outline" disabled={statusPending}>
                      {row.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    </Button>
                  </form>
                </div>
              </li>
            ))}
            {documentTypes.length === 0 ? (
              <li className="p-3 text-sm text-[var(--issm-muted)]">No document types yet.</li>
            ) : null}
          </ul>
          {statusResult && !statusResult.ok ? (
            <p className="text-sm text-red-700" role="alert">
              {statusResult.message}
            </p>
          ) : null}
          </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Programme offering requirements" description="Required and optional documents for the selected offering.">
          <div className="space-y-4">
          <label className="block text-xs font-semibold uppercase">
            Programme offering
            <select
              className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              value={selectedOfferingId}
              onChange={(event) => {
                const url = new URL(window.location.href);
                url.searchParams.set("offeringId", event.target.value);
                router.push(`${url.pathname}?${url.searchParams.toString()}`);
              }}
            >
              <option value="">Select offering</option>
              {offerings.map((offering) => (
                <option key={offering.id} value={offering.id}>
                  {offering.programme_code} — {offering.programme_name} ({offering.status})
                </option>
              ))}
            </select>
          </label>

          {selectedOffering ? (
            <form data-issm-confirm="save" action={reqAction} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input
                type="hidden"
                name="admissionProgramOfferingId"
                value={selectedOffering.id}
              />
              <label className="text-xs font-semibold uppercase">
                Document type
                <select
                  name="documentTypeId"
                  required
                  className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select type
                  </option>
                  {activeTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.name} ({type.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Level
                <select
                  name="requirementLevel"
                  required
                  defaultValue="REQUIRED"
                  className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                >
                  {ADMISSION_DOCUMENT_REQUIREMENT_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Display order
                <Input name="displayOrder" type="number" min={0} defaultValue={100} className="mt-1" />
              </label>
              <label className="text-xs font-semibold uppercase">
                Instructions
                <Input name="instructions" className="mt-1" />
              </label>
              {reqResult && !reqResult.ok ? (
                <p className="text-sm text-red-700 md:col-span-2" role="alert">
                  {reqResult.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={reqPending || activeTypes.length === 0} loading={reqPending} loadingLabel="Saving…">
                  Add requirement
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-[var(--issm-muted)]">
              Select a programme offering to manage its document checklist.
            </p>
          )}

          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {requirements.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div>
                  <p className="font-semibold">
                    {row.document_type_name}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">
                      {row.document_type_code}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {row.requirement_level} · order {row.display_order} · {row.status}
                  </p>
                  {row.instructions ? (
                    <p className="text-xs text-[var(--issm-muted)]">{row.instructions}</p>
                  ) : null}
                </div>
                <form data-issm-confirm="delete" action={statusAction}>
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="id" value={row.id} />
                  <input type="hidden" name="kind" value="requirement" />
                  <input
                    type="hidden"
                    name="status"
                    value={row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
                  />
                  <Button type="submit" variant="outline" disabled={statusPending}>
                    {row.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </Button>
                </form>
              </li>
            ))}
            {selectedOffering && requirements.length === 0 ? (
              <li className="p-3 text-sm text-[var(--issm-muted)]">
                No requirements configured for this offering.
              </li>
            ) : null}
          </ul>
          </div>
      </AdmissionsSectionCard>
    </div>
  );
}
