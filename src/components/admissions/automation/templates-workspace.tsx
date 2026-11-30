"use client";

import { useActionState, useState } from "react";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  installDefaultAdmissionsTemplatesAction,
  saveCommunicationTemplateAction,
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = templates.find((t) => t.id === editingId) ?? null;
  const installedCodes = new Set(templates.map((t) => t.code).filter(Boolean));
  const missingDefaults = ADMISSION_DEFAULT_TEMPLATE_CODES.filter((code) => !installedCodes.has(code));

  const [installResult, installAction, installPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      installDefaultAdmissionsTemplatesAction(formData),
    null,
  );

  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) => {
      const res = await saveCommunicationTemplateAction(formData);
      if (res.ok) setEditingId(null);
      return res;
    },
    null,
  );
  useActionResultToast(installResult);
  useActionResultToast(result);

  return (
    <div className="space-y-5">
      {canManage ? (
        <AdmissionsSectionCard
          title="Default templates and reminder rules"
          description={
            (missingDefaults.length === 0
              ? "All default admissions templates are installed."
              : `${missingDefaults.length} of ${ADMISSION_DEFAULT_TEMPLATE_CODES.length} default templates are not installed yet. Existing templates are never overwritten.`) +
            " Also installs the default MET and interview reminder rules (24 hours and 2 hours before) if missing."
          }
        >
          <form data-issm-confirm="update" action={installAction} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="institutionId" value={institutionId ?? ""} />
            <Button type="submit" disabled={installPending} loading={installPending} loadingLabel="Installing…">
              Install defaults
            </Button>
            {installResult ? (
              <p className={`text-sm ${installResult.ok ? "text-green-700" : "text-red-700"}`}>
                {installResult.message}
              </p>
            ) : null}
          </form>
        </AdmissionsSectionCard>
      ) : null}

      {canManage ? (
        <AdmissionsSectionCard
          title={editing ? `Edit ${editing.name}` : "New template"}
          description="Use {{variable}} placeholders from the allowlist only."
        >
          <form data-issm-confirm="save" action={action} className="grid gap-3">
            {editing ? <input type="hidden" name="templateId" value={editing.id} /> : null}
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-sm">
                Name
                <Input name="name" required defaultValue={editing?.name ?? ""} className="mt-1" />
              </label>
              {!editing ? (
                <label className="text-sm">
                  Channel
                  <select name="channel" required className="mt-1 w-full rounded-md border px-3 py-2 text-sm">
                    <option value="EMAIL">Email</option>
                    <option value="WHATSAPP">WhatsApp</option>
                  </select>
                </label>
              ) : (
                <input type="hidden" name="channel" value={editing.channel} />
              )}
            </div>
            <label className="text-sm">
              Subject (email)
              <Input name="subject" defaultValue={editing?.subject ?? ""} className="mt-1" />
            </label>
            <label className="text-sm">
              Body text
              <textarea
                name="bodyText"
                rows={4}
                defaultValue={editing?.body_text ?? ""}
                className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm">
              Body HTML (email)
              <textarea
                name="bodyHtml"
                rows={3}
                defaultValue={editing?.body_html ?? ""}
                className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
              />
            </label>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-sm">
                WhatsApp template name
                <Input
                  name="whatsappTemplateName"
                  defaultValue={editing?.whatsapp_template_name ?? ""}
                  className="mt-1"
                />
              </label>
              <label className="text-sm">
                WhatsApp language
                <Input
                  name="whatsappLanguage"
                  defaultValue={editing?.whatsapp_language ?? "en"}
                  className="mt-1"
                />
              </label>
            </div>
            <input type="hidden" name="active" value="true" />
            <div className="flex gap-2">
              <Button type="submit" disabled={pending} loading={pending} loadingLabel="Saving…">
                Save template
              </Button>
              {editing ? (
                <Button type="button" variant="outline" onClick={() => setEditingId(null)}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </form>
          {result ? (
            <p className={`mt-2 text-sm ${result.ok ? "text-green-700" : "text-red-700"}`}>{result.message}</p>
          ) : null}
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard title="Templates" description={`${templates.length} template(s)`}>
        {templates.length === 0 ? (
          <AdmissionsEmptyState title="No templates" description="Create an email or WhatsApp template first." />
        ) : (
          <ul className="divide-y divide-[var(--issm-border)]">
            {templates.map((template) => (
              <li key={template.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="m-0 font-medium">
                    {template.name}
                    {template.code ? (
                      <span className="ml-2 font-mono text-xs text-[var(--issm-muted)]">{template.code}</span>
                    ) : null}
                  </p>
                  <p className="m-0 text-[var(--issm-muted)]">
                    {template.channel}
                    {template.whatsapp_template_name ? ` · ${template.whatsapp_template_name}` : ""}
                    {template.subject ? ` · ${template.subject}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <AdmissionsStatusBadge
                    label={template.active ? "Active" : "Inactive"}
                    tone={template.active ? "success" : "neutral"}
                  />
                  {canManage ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => setEditingId(template.id)}>
                      Edit
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
