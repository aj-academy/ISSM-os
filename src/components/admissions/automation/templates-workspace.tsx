"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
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
  installDefaultAdmissionsTemplatesAction,
  saveCommunicationTemplateAction,
  setCommunicationTemplateActiveAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import { ADMISSION_DEFAULT_TEMPLATE_CODES } from "@/lib/admissions/communications/default-templates";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";

export function AutomationTemplatesWorkspace({
  templates,
  canManage,
  institutionId,
}: {
  templates: AdmissionCommunicationTemplate[];
  canManage: boolean;
  institutionId?: string;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdmissionCommunicationTemplate | null>(null);

  const installedCodes = new Set(templates.map((t) => t.code).filter(Boolean));
  const missingDefaults = ADMISSION_DEFAULT_TEMPLATE_CODES.filter(
    (code) => !installedCodes.has(code),
  );
  const activeCount = templates.filter((t) => t.active).length;

  const [installResult, installAction, installPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      installDefaultAdmissionsTemplatesAction(formData),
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

  useActionResultToast(installResult);
  useActionResultToast(saveResult);
  useActionResultToast(statusResult);

  function openCreate() {
    setEditing(null);
    setModalOpen(true);
  }

  function openEdit(template: AdmissionCommunicationTemplate) {
    setEditing(template);
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setEditing(null);
  }

  return (
    <div className="space-y-5">
      {canManage ? (
        <AdmissionsSectionCard
          title="Defaults"
          description={
            missingDefaults.length === 0
              ? "Default email templates and MET / interview reminder rules are ready."
              : `${missingDefaults.length} default template(s) still missing. Existing items are never overwritten.`
          }
          actions={
            <form data-issm-confirm="update" action={installAction}>
              <input type="hidden" name="institutionId" value={institutionId ?? ""} />
              <Button
                type="submit"
                size="sm"
                disabled={installPending}
                loading={installPending}
                loadingLabel="Installing…"
              >
                {missingDefaults.length === 0 ? "Re-check defaults" : "Install defaults"}
              </Button>
            </form>
          }
        >
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            Installs missing templates plus MET / interview reminders (24h and 2h).{" "}
            <Link href="/admissions/automation/rules" className="font-semibold text-[var(--issm-navy)]">
              Manage reminder rules
            </Link>
          </p>
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard
        title="Templates"
        description={`${activeCount} active · ${templates.length} total`}
        actions={
          canManage ? (
            <Button type="button" size="sm" onClick={openCreate}>
              + New template
            </Button>
          ) : null
        }
      >
        {statusResult && !statusResult.ok ? (
          <AdmissionsErrorState description={statusResult.message} />
        ) : null}

        {templates.length === 0 ? (
          <AdmissionsEmptyState
            title="No templates yet"
            description={
              canManage
                ? "Install defaults or create an email / WhatsApp template."
                : "Ask an Admissions manager to install templates."
            }
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Template</th>
                <th className="px-2 py-2 font-semibold">Channel</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                {canManage ? <th className="px-2 py-2 font-semibold">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {templates.map((template) => (
                <tr key={template.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3 align-top">
                    <p className="m-0 font-semibold text-[var(--issm-ink)]">{template.name}</p>
                    <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                      {template.code ? (
                        <span className="font-mono">{template.code}</span>
                      ) : (
                        "Custom"
                      )}
                      {template.subject ? ` · ${template.subject}` : ""}
                      {template.whatsapp_template_name
                        ? ` · ${template.whatsapp_template_name}`
                        : ""}
                    </p>
                  </td>
                  <td className="px-2 py-3 align-top text-sm">{template.channel}</td>
                  <td className="px-2 py-3 align-top">
                    <AdmissionsStatusBadge
                      label={template.active ? "Active" : "Deleted"}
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
                          onClick={() => openEdit(template)}
                        >
                          Edit
                        </Button>
                        <form data-issm-confirm="delete" action={statusAction}>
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
                            {template.active ? "Delete" : "Restore"}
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
      </AdmissionsSectionCard>

      <AdmissionsModal
        open={modalOpen}
        onClose={closeModal}
        title={editing ? "Edit template" : "New template"}
        description="Use {{variable}} placeholders from the allowlist only."
        size="lg"
        footer={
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
        }
      >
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
                  defaultValue="EMAIL"
                >
                  <option value="EMAIL">Email</option>
                  <option value="WHATSAPP">WhatsApp</option>
                </select>
              </AdmissionsField>
            ) : (
              <input type="hidden" name="channel" value={editing.channel} />
            )}
          </div>
          <AdmissionsField id="template-subject" label="Subject (email)">
            <Input
              id="template-subject"
              name="subject"
              defaultValue={editing?.subject ?? ""}
              key={`subject-${editing?.id ?? "new"}`}
            />
          </AdmissionsField>
          <AdmissionsField id="template-body-text" label="Body text">
            <textarea
              id="template-body-text"
              name="bodyText"
              rows={4}
              defaultValue={editing?.body_text ?? ""}
              className={admissionsTextareaClassName}
              key={`body-${editing?.id ?? "new"}`}
            />
          </AdmissionsField>
          <AdmissionsField id="template-body-html" label="Body HTML (email)">
            <textarea
              id="template-body-html"
              name="bodyHtml"
              rows={3}
              defaultValue={editing?.body_html ?? ""}
              className={admissionsTextareaClassName}
              key={`html-${editing?.id ?? "new"}`}
            />
          </AdmissionsField>
          <div className="grid gap-3 md:grid-cols-2">
            <AdmissionsField id="template-wa-name" label="WhatsApp template name">
              <Input
                id="template-wa-name"
                name="whatsappTemplateName"
                defaultValue={editing?.whatsapp_template_name ?? ""}
                key={`wa-name-${editing?.id ?? "new"}`}
              />
            </AdmissionsField>
            <AdmissionsField id="template-wa-lang" label="WhatsApp language">
              <Input
                id="template-wa-lang"
                name="whatsappLanguage"
                defaultValue={editing?.whatsapp_language ?? "en"}
                key={`wa-lang-${editing?.id ?? "new"}`}
              />
            </AdmissionsField>
          </div>
          <AdmissionsField id="template-active" label="Status">
            <select
              id="template-active"
              name="active"
              className={admissionsControlClassName}
              defaultValue={editing?.active === false ? "false" : "true"}
              key={`active-${editing?.id ?? "new"}`}
            >
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </AdmissionsField>
          {saveResult && !saveResult.ok ? (
            <AdmissionsErrorState description={saveResult.message} />
          ) : null}
        </form>
      </AdmissionsModal>
    </div>
  );
}
