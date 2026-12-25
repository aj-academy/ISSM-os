"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsModal,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import {
  duplicateCommunicationTemplateAction,
  installDefaultAdmissionsTemplatesAction,
  installDefaultWhatsAppTemplatesAction,
  saveCommunicationTemplateAction,
  setCommunicationTemplateActiveAction,
  syncWhatsAppTemplateMetaStatusesAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import { ADMISSION_DEFAULT_TEMPLATE_CODES } from "@/lib/admissions/communications/default-templates";
import { ADMISSION_DEFAULT_WHATSAPP_TEMPLATE_CODES } from "@/lib/admissions/communications/default-whatsapp-templates";
import {
  ADMISSION_TEMPLATE_META_CATEGORIES,
  ADMISSION_TEMPLATE_META_CATEGORY_LABELS,
  ADMISSION_TEMPLATE_META_STATUSES,
  ADMISSION_TEMPLATE_META_STATUS_LABELS,
  ADMISSION_TEMPLATE_PRIMARY_LANGUAGE_LABELS,
  ADMISSION_TEMPLATE_PRIMARY_LANGUAGES,
  ADMISSION_TEMPLATE_PRODUCT_CATEGORIES,
  ADMISSION_TEMPLATE_PRODUCT_CATEGORY_LABELS,
  ADMISSION_TEMPLATE_SAMPLE_PREVIEW_VARS,
  buildTemplatePreviewText,
  isAdmissionTemplateMetaStatus,
  isAdmissionTemplateProductCategory,
  metaStatusBadgeTone,
  type AdmissionTemplateMetaStatus,
} from "@/lib/admissions/communications/template-manager-policy";
import { ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST } from "@/lib/admissions/communications/policy";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";

type ChannelFilter = "ALL" | "WHATSAPP" | "EMAIL";
type ModalMode = "edit" | "preview";

function productLabel(value: string | null | undefined) {
  if (value && isAdmissionTemplateProductCategory(value)) {
    return ADMISSION_TEMPLATE_PRODUCT_CATEGORY_LABELS[value];
  }
  return "Uncategorised";
}

function metaStatusLabel(value: string | null | undefined) {
  if (value && isAdmissionTemplateMetaStatus(value)) {
    return ADMISSION_TEMPLATE_META_STATUS_LABELS[value];
  }
  return "Draft";
}

export function AutomationTemplatesWorkspace({
  templates,
  canManage,
  institutionId,
  lockedChannel,
}: {
  templates: AdmissionCommunicationTemplate[];
  canManage: boolean;
  institutionId?: string;
  lockedChannel?: "EMAIL" | "WHATSAPP";
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>("edit");
  const [editing, setEditing] = useState<AdmissionCommunicationTemplate | null>(null);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>(lockedChannel ?? "ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [metaStatusFilter, setMetaStatusFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  const installedCodes = new Set(templates.map((t) => t.code).filter(Boolean));
  const missingEmailDefaults = ADMISSION_DEFAULT_TEMPLATE_CODES.filter(
    (code) => !installedCodes.has(code),
  );
  const missingWhatsAppDefaults = ADMISSION_DEFAULT_WHATSAPP_TEMPLATE_CODES.filter(
    (code) => !installedCodes.has(code),
  );
  const activeCount = templates.filter((t) => t.active).length;
  const whatsappCount = templates.filter((t) => t.channel === "WHATSAPP").length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((template) => {
      if (channelFilter !== "ALL" && template.channel !== channelFilter) return false;
      if (categoryFilter !== "ALL" && (template.product_category ?? "") !== categoryFilter) {
        return false;
      }
      if (metaStatusFilter !== "ALL") {
        const status = template.meta_status ?? "DRAFT";
        if (status !== metaStatusFilter) return false;
      }
      if (!q) return true;
      const haystack = [
        template.name,
        template.code,
        template.subject,
        template.whatsapp_template_name,
        template.body_text,
        template.product_category,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [templates, channelFilter, categoryFilter, metaStatusFilter, search]);

  const [installResult, installAction, installPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      installDefaultAdmissionsTemplatesAction(formData),
    null,
  );

  const [waInstallResult, waInstallAction, waInstallPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      installDefaultWhatsAppTemplatesAction(formData),
    null,
  );

  const [syncResult, syncAction, syncPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, _formData: FormData) =>
      syncWhatsAppTemplateMetaStatusesAction(),
    null,
  );

  const [saveResult, saveAction, savePending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) => {
      const res = await saveCommunicationTemplateAction(formData);
      if (res.ok) {
        setModalOpen(false);
        setEditing(null);
      }
      return res;
    },
    null,
  );

  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      setCommunicationTemplateActiveAction(formData),
    null,
  );

  const [duplicateResult, duplicateAction, duplicatePending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      duplicateCommunicationTemplateAction(formData),
    null,
  );

  useActionResultToast(installResult);
  useActionResultToast(waInstallResult);
  useActionResultToast(syncResult);
  useActionResultToast(saveResult);
  useActionResultToast(statusResult);
  useActionResultToast(duplicateResult);

  function openCreate() {
    setEditing(null);
    setModalMode("edit");
    setModalOpen(true);
  }

  function openEdit(template: AdmissionCommunicationTemplate) {
    setEditing(template);
    setModalMode("edit");
    setModalOpen(true);
  }

  function openPreview(template: AdmissionCommunicationTemplate) {
    setEditing(template);
    setModalMode("preview");
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setEditing(null);
    setModalMode("edit");
  }

  const previewBody = buildTemplatePreviewText(
    editing?.body_text ?? "",
    ADMISSION_TEMPLATE_SAMPLE_PREVIEW_VARS,
  );
  const previewSubject = buildTemplatePreviewText(
    editing?.subject ?? "",
    ADMISSION_TEMPLATE_SAMPLE_PREVIEW_VARS,
  );

  return (
    <div className="space-y-5">
      {canManage ? (
        <AdmissionsSectionCard
          title="Template libraries"
          description="Install missing defaults without overwriting staff edits or restoring deleted templates. Live WhatsApp send stays off until Meta approval and channel go-live."
          actions={
            <div className="flex flex-wrap gap-2">
              <form data-issm-confirm="update" action={installAction}>
                <input type="hidden" name="institutionId" value={institutionId ?? ""} />
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={installPending}
                  loading={installPending}
                  loadingLabel="Installing…"
                >
                  {missingEmailDefaults.length === 0
                    ? "Re-check email defaults"
                    : `Install email defaults (${missingEmailDefaults.length})`}
                </Button>
              </form>
              <form data-issm-confirm="update" action={waInstallAction}>
                <input type="hidden" name="institutionId" value={institutionId ?? ""} />
                <Button
                  type="submit"
                  size="sm"
                  disabled={waInstallPending}
                  loading={waInstallPending}
                  loadingLabel="Preparing…"
                >
                  {missingWhatsAppDefaults.length === 0
                    ? "Re-check WhatsApp catalog"
                    : `Prepare WhatsApp templates (${missingWhatsAppDefaults.length})`}
                </Button>
              </form>
              <form data-issm-confirm="update" action={syncAction}>
                <Button
                  type="submit"
                  size="sm"
                  variant="ghost"
                  disabled={syncPending}
                  loading={syncPending}
                  loadingLabel="Syncing…"
                >
                  Sync Meta statuses
                </Button>
              </form>
            </div>
          }
        >
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            WhatsApp catalog covers admissions utility and marketing messages. Existing journey
            shells are reused by code.{" "}
            <Link href="/admissions/communications/email-automation?tab=rules" className="font-semibold text-[var(--issm-navy)]">
              Manage reminder rules
            </Link>
            {" · "}
            <Link
              href="/admissions/communications/whatsapp-automation?tab=journeys"
              className="font-semibold text-[var(--issm-navy)]"
            >
              Journeys stay disabled
            </Link>
          </p>
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard
        title="Templates"
        description={`${activeCount} enabled · ${whatsappCount} WhatsApp · ${templates.length} total`}
        actions={
          canManage ? (
            <Button type="button" size="sm" onClick={openCreate}>
              + New template
            </Button>
          ) : null
        }
      >
        <div className="mb-4 grid gap-3 md:grid-cols-4">
          {lockedChannel ? null : (
          <AdmissionsField id="filter-channel" label="Channel">
            <select
              id="filter-channel"
              className={admissionsControlClassName}
              value={channelFilter}
              onChange={(event) => setChannelFilter(event.target.value as ChannelFilter)}
            >
              <option value="ALL">All channels</option>
              <option value="WHATSAPP">WhatsApp</option>
              <option value="EMAIL">Email</option>
            </select>
          </AdmissionsField>
          )}
          <AdmissionsField id="filter-category" label="Category">
            <select
              id="filter-category"
              className={admissionsControlClassName}
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
            >
              <option value="ALL">All categories</option>
              {ADMISSION_TEMPLATE_PRODUCT_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {ADMISSION_TEMPLATE_PRODUCT_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </AdmissionsField>
          <AdmissionsField id="filter-meta-status" label="Meta status">
            <select
              id="filter-meta-status"
              className={admissionsControlClassName}
              value={metaStatusFilter}
              onChange={(event) => setMetaStatusFilter(event.target.value)}
            >
              <option value="ALL">All statuses</option>
              {ADMISSION_TEMPLATE_META_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {ADMISSION_TEMPLATE_META_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </AdmissionsField>
          <AdmissionsField id="filter-search" label="Search">
            <Input
              id="filter-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name, code, content…"
            />
          </AdmissionsField>
        </div>

        {statusResult && !statusResult.ok ? (
          <AdmissionsErrorState description={statusResult.message} />
        ) : null}

        {filtered.length === 0 ? (
          <AdmissionsEmptyState
            title="No templates match"
            description={
              canManage
                ? "Adjust filters, prepare the WhatsApp catalog, or create a template."
                : "Ask an Admissions manager to install templates."
            }
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Template</th>
                <th className="px-2 py-2 font-semibold">Channel</th>
                <th className="px-2 py-2 font-semibold">Category</th>
                <th className="px-2 py-2 font-semibold">Meta</th>
                <th className="px-2 py-2 font-semibold">Enabled</th>
                {canManage ? <th className="px-2 py-2 font-semibold">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {filtered.map((template) => {
                const metaStatus = (template.meta_status ?? "DRAFT") as AdmissionTemplateMetaStatus;
                return (
                  <tr key={template.id} className="border-b border-[var(--issm-line)]">
                    <td className="px-2 py-3 align-top">
                      <p className="m-0 font-semibold text-[var(--issm-ink)]">{template.name}</p>
                      <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                        {template.code ? (
                          <span className="font-mono">{template.code}</span>
                        ) : (
                          "Custom"
                        )}
                        {template.whatsapp_template_name
                          ? ` · ${template.whatsapp_template_name}`
                          : ""}
                        {template.primary_language || template.whatsapp_language
                          ? ` · ${(template.primary_language || template.whatsapp_language || "en").toUpperCase()}`
                          : ""}
                      </p>
                      {template.usage_notes ? (
                        <p className="mt-1 m-0 text-[11px] text-[var(--issm-muted)]">
                          {template.usage_notes}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-2 py-3 align-top text-sm">{template.channel}</td>
                    <td className="px-2 py-3 align-top text-sm">
                      {productLabel(template.product_category)}
                      {template.meta_category ? (
                        <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                          {
                            ADMISSION_TEMPLATE_META_CATEGORY_LABELS[
                              template.meta_category as keyof typeof ADMISSION_TEMPLATE_META_CATEGORY_LABELS
                            ] ?? template.meta_category
                          }
                        </p>
                      ) : null}
                    </td>
                    <td className="px-2 py-3 align-top">
                      <AdmissionsStatusBadge
                        label={metaStatusLabel(metaStatus)}
                        tone={metaStatusBadgeTone(metaStatus)}
                      />
                    </td>
                    <td className="px-2 py-3 align-top">
                      <AdmissionsStatusBadge
                        label={template.active ? "Enabled" : "Disabled"}
                        tone={template.active ? "success" : "neutral"}
                      />
                    </td>
                    {canManage ? (
                      <td className="px-2 py-3 align-top">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openPreview(template)}
                          >
                            Preview
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openEdit(template)}
                          >
                            Edit
                          </Button>
                          <form data-issm-confirm="update" action={duplicateAction}>
                            <input type="hidden" name="templateId" value={template.id} />
                            <Button
                              type="submit"
                              size="sm"
                              variant="ghost"
                              disabled={duplicatePending}
                            >
                              Duplicate
                            </Button>
                          </form>
                          <form data-issm-confirm="update" action={statusAction}>
                            <input type="hidden" name="templateId" value={template.id} />
                            <input
                              type="hidden"
                              name="active"
                              value={template.active ? "false" : "true"}
                            />
                            <Button
                              type="submit"
                              size="sm"
                              variant="ghost"
                              disabled={statusPending}
                            >
                              {template.active ? "Disable" : "Enable"}
                            </Button>
                          </form>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>

      <AdmissionsModal
        open={modalOpen}
        onClose={closeModal}
        title={
          modalMode === "preview"
            ? "Template preview"
            : editing
              ? "Edit template"
              : "New template"
        }
        description={
          modalMode === "preview"
            ? "Sample student data is shown for staff review only."
            : "Use {{variable}} placeholders from the allowlist. Meta Approved status comes from provider sync only."
        }
        size="lg"
        footer={
          modalMode === "preview" ? (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={closeModal}>
                Close
              </Button>
              {editing ? (
                <Button type="button" size="sm" onClick={() => setModalMode("edit")}>
                  Edit
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={closeModal} disabled={savePending}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="automation-template-form"
                size="sm"
                disabled={savePending}
                loading={savePending}
                loadingLabel="Saving…"
              >
                {editing ? "Save changes" : "Create template"}
              </Button>
            </>
          )
        }
      >
        {modalMode === "preview" && editing ? (
          <div className="space-y-3">
            <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3">
              <p className="m-0 text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                {editing.channel} · {productLabel(editing.product_category)} ·{" "}
                {metaStatusLabel(editing.meta_status)}
              </p>
              {previewSubject ? (
                <p className="mt-2 m-0 text-sm font-semibold text-[var(--issm-ink)]">
                  {previewSubject}
                </p>
              ) : null}
              <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-relaxed text-[var(--issm-ink)]">
                {previewBody || "No body text yet."}
              </pre>
            </div>
            {editing.usage_notes ? (
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                <span className="font-semibold text-[var(--issm-ink)]">When used: </span>
                {editing.usage_notes}
              </p>
            ) : null}
            {editing.audience_notes ? (
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                <span className="font-semibold text-[var(--issm-ink)]">Who can receive: </span>
                {editing.audience_notes}
              </p>
            ) : null}
          </div>
        ) : (
          <form
            data-issm-confirm="save"
            id="automation-template-form"
            action={saveAction}
            className="grid gap-3"
          >
            {editing ? <input type="hidden" name="templateId" value={editing.id} /> : null}
            <div className="grid gap-3 md:grid-cols-2">
              <AdmissionsField id="template-name" label="Name" required>
                <Input
                  id="template-name"
                  name="name"
                  required
                  defaultValue={editing?.name ?? ""}
                  key={`name-${editing?.id ?? "new"}`}
                />
              </AdmissionsField>
              {!editing ? (
                <AdmissionsField id="template-channel" label="Channel" required>
                  <select
                    id="template-channel"
                    name="channel"
                    required
                    className={admissionsControlClassName}
                    defaultValue="WHATSAPP"
                  >
                    <option value="WHATSAPP">WhatsApp</option>
                    <option value="EMAIL">Email</option>
                  </select>
                </AdmissionsField>
              ) : (
                <input type="hidden" name="channel" value={editing.channel} />
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <AdmissionsField id="template-product-category" label="Category">
                <select
                  id="template-product-category"
                  name="productCategory"
                  className={admissionsControlClassName}
                  defaultValue={editing?.product_category ?? "ADMISSIONS"}
                  key={`cat-${editing?.id ?? "new"}`}
                >
                  {ADMISSION_TEMPLATE_PRODUCT_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {ADMISSION_TEMPLATE_PRODUCT_CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="template-primary-language" label="Language">
                <select
                  id="template-primary-language"
                  name="primaryLanguage"
                  className={admissionsControlClassName}
                  defaultValue={editing?.primary_language ?? editing?.whatsapp_language ?? "en"}
                  key={`lang-${editing?.id ?? "new"}`}
                >
                  {ADMISSION_TEMPLATE_PRIMARY_LANGUAGES.map((language) => (
                    <option key={language} value={language}>
                      {ADMISSION_TEMPLATE_PRIMARY_LANGUAGE_LABELS[language]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <AdmissionsField id="template-meta-category" label="Meta category (WhatsApp)">
                <select
                  id="template-meta-category"
                  name="metaCategory"
                  className={admissionsControlClassName}
                  defaultValue={editing?.meta_category ?? "UTILITY"}
                  key={`meta-cat-${editing?.id ?? "new"}`}
                >
                  <option value="">Not set</option>
                  {ADMISSION_TEMPLATE_META_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {ADMISSION_TEMPLATE_META_CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="template-meta-status" label="Lifecycle status">
                <select
                  id="template-meta-status"
                  name="metaStatus"
                  className={admissionsControlClassName}
                  defaultValue={
                    editing?.meta_status === "APPROVED"
                      ? "APPROVED"
                      : editing?.meta_status ?? "DRAFT"
                  }
                  key={`meta-status-${editing?.id ?? "new"}`}
                >
                  {ADMISSION_TEMPLATE_META_STATUSES.filter(
                    (status) =>
                      status !== "APPROVED" || editing?.meta_status === "APPROVED",
                  ).map((status) => (
                    <option key={status} value={status}>
                      {ADMISSION_TEMPLATE_META_STATUS_LABELS[status]}
                      {status === "APPROVED" ? " (from Meta sync only)" : ""}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
            </div>

            <AdmissionsField id="template-subject" label="Subject (email)">
              <Input
                id="template-subject"
                name="subject"
                defaultValue={editing?.subject ?? ""}
                key={`subject-${editing?.id ?? "new"}`}
              />
            </AdmissionsField>
            <AdmissionsField id="template-body-text" label="Message body">
              <textarea
                id="template-body-text"
                name="bodyText"
                rows={6}
                defaultValue={editing?.body_text ?? ""}
                className={admissionsTextareaClassName}
                key={`body-${editing?.id ?? "new"}`}
              />
            </AdmissionsField>
            <p className="m-0 text-[11px] text-[var(--issm-muted)]">
              Placeholders: {ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST.join(", ")}
            </p>
            {editing?.body_html ? (
              <input type="hidden" name="bodyHtml" value={editing.body_html} />
            ) : null}

            <div className="grid gap-3 md:grid-cols-2">
              <AdmissionsField id="template-wa-name" label="WhatsApp template name">
                <Input
                  id="template-wa-name"
                  name="whatsappTemplateName"
                  defaultValue={editing?.whatsapp_template_name ?? ""}
                  key={`wa-name-${editing?.id ?? "new"}`}
                  placeholder="issm_example_utility"
                />
              </AdmissionsField>
              <AdmissionsField id="template-wa-lang" label="WhatsApp language code">
                <Input
                  id="template-wa-lang"
                  name="whatsappLanguage"
                  defaultValue={editing?.whatsapp_language ?? "en"}
                  key={`wa-lang-${editing?.id ?? "new"}`}
                />
              </AdmissionsField>
            </div>

            <AdmissionsField
              id="template-variable-map"
              label="Positional variable map (JSON)"
            >
              <textarea
                id="template-variable-map"
                name="variableMap"
                rows={3}
                defaultValue={
                  editing?.variable_map && Object.keys(editing.variable_map).length > 0
                    ? JSON.stringify(editing.variable_map, null, 2)
                    : '{\n  "1": "applicant_name"\n}'
                }
                className={admissionsTextareaClassName}
                key={`vmap-${editing?.id ?? "new"}`}
              />
            </AdmissionsField>

            <AdmissionsField id="template-usage-notes" label="When this message is used">
              <textarea
                id="template-usage-notes"
                name="usageNotes"
                rows={2}
                defaultValue={editing?.usage_notes ?? ""}
                className={admissionsTextareaClassName}
                key={`usage-${editing?.id ?? "new"}`}
              />
            </AdmissionsField>
            <AdmissionsField id="template-audience-notes" label="Who can receive it">
              <textarea
                id="template-audience-notes"
                name="audienceNotes"
                rows={2}
                defaultValue={editing?.audience_notes ?? ""}
                className={admissionsTextareaClassName}
                key={`audience-${editing?.id ?? "new"}`}
              />
            </AdmissionsField>

            <AdmissionsField id="template-active" label="Enabled in CRM">
              <select
                id="template-active"
                name="active"
                className={admissionsControlClassName}
                defaultValue={editing?.active === false ? "false" : "true"}
                key={`active-${editing?.id ?? "new"}`}
              >
                <option value="true">Enabled</option>
                <option value="false">Disabled</option>
              </select>
            </AdmissionsField>
            {saveResult && !saveResult.ok ? (
              <AdmissionsErrorState description={saveResult.message} />
            ) : null}
          </form>
        )}
      </AdmissionsModal>
    </div>
  );
}
