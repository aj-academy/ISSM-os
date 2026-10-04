"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  ensureIntegrationsAction,
  generateWebsiteApiKeyAction,
  saveFieldMappingsAction,
  saveIntegrationSecretsAction,
  syncGoogleSheetsAction,
  testIntegrationAction,
  updateIntegrationConfigAction,
  type AdmissionsIntegrationActionResult,
} from "@/server/actions/admissions-integrations";
import {
  ADMISSION_INTEGRATION_PROVIDER_LABELS,
  type AdmissionIntegrationProvider,
} from "@/types/admissions";
import type { AdmissionIntegrationPublic } from "@/server/services/admissions/integrations";

function toneForStatus(status: string) {
  switch (status) {
    case "CONNECTED":
      return "success" as const;
    case "ERROR":
      return "danger" as const;
    case "DISABLED":
      return "neutral" as const;
    default:
      return "info" as const;
  }
}

function readinessCopy(integration: AdmissionIntegrationPublic) {
  const secrets = String(integration.secrets_status ?? "");
  if (integration.status === "CONNECTED" && integration.enabled) {
    return {
      label: "Configured",
      detail: "Provider credentials are present and the integration is enabled.",
    };
  }
  if (integration.status === "ERROR") {
    return {
      label: "Requires attention",
      detail:
        integration.last_error_summary ??
        "The last provider attempt failed. Review history and re-test when credentials are ready.",
    };
  }
  if (integration.status === "DISABLED" || !integration.enabled) {
    return {
      label: "Disabled",
      detail: "This provider is turned off for the institution.",
    };
  }
  if (secrets === "Not Configured" || /not configured|missing|absent/i.test(secrets)) {
    return {
      label: "Requires provider input",
      detail:
        "Provider configuration has not been completed for this environment. An Admin must supply credentials before live intake.",
    };
  }
  return {
    label: "Not configured",
    detail:
      "Provider configuration has not been completed for this environment. Status reflects stored config only — not a live health check.",
  };
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type IntegrationFieldMapping = { external_field: string; issm_field: string };

const ISSM_MAPPING_FIELDS: Array<{ value: string; label: string }> = [
  { value: "first_name", label: "First name" },
  { value: "last_name", label: "Last name" },
  { value: "middle_name", label: "Middle name" },
  { value: "full_name", label: "Full name" },
  { value: "mobile", label: "Mobile" },
  { value: "email", label: "Email" },
  { value: "programme_code", label: "Programme code" },
  { value: "offering_code", label: "Offering code" },
  { value: "source", label: "Source" },
  { value: "enquiry_summary", label: "Enquiry summary" },
  { value: "external_form_or_campaign", label: "Form / campaign" },
  { value: "ignore", label: "Ignore" },
];

function FieldMappingEditor({
  integrationId,
  initialMappings,
}: {
  integrationId: string;
  initialMappings: IntegrationFieldMapping[];
}) {
  const [rows, setRows] = useState<IntegrationFieldMapping[]>(
    initialMappings.length > 0
      ? initialMappings
      : [{ external_field: "", issm_field: "first_name" }],
  );
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      saveFieldMappingsAction(formData),
    null,
  );
  const cleaned = rows
    .map((row) => ({ external_field: row.external_field.trim(), issm_field: row.issm_field }))
    .filter((row) => row.external_field);

  return (
    <form
      action={action}
      className="space-y-2 rounded border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3"
    >
      <input type="hidden" name="integrationId" value={integrationId} />
      <input type="hidden" name="mappingsJson" value={JSON.stringify(cleaned)} />
      <p className="m-0 text-xs font-semibold text-[var(--issm-ink)]">Field mapping</p>
      <p className="m-0 text-xs text-[var(--issm-muted)]">
        Map website payload fields to ISSM fields. Each ISSM field can be mapped once (except
        Ignore). Built-in defaults (first_name, last_name, name, mobile, phone, email, offering_code,
        programme_code) still apply to any ISSM field or external field you do not map.{" "}
        <code>offering_id</code> is always read directly from the payload.
      </p>
      <div className="space-y-2">
        {rows.map((row, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <input
              value={row.external_field}
              placeholder="external_field"
              aria-label={`External field ${index + 1}`}
              onChange={(event) =>
                setRows((current) =>
                  current.map((item, i) =>
                    i === index ? { ...item, external_field: event.target.value } : item,
                  ),
                )
              }
              className="h-9 w-48 rounded border border-[var(--issm-border)] px-2 text-sm"
            />
            <span aria-hidden>→</span>
            <select
              value={row.issm_field}
              aria-label={`ISSM field ${index + 1}`}
              onChange={(event) =>
                setRows((current) =>
                  current.map((item, i) =>
                    i === index ? { ...item, issm_field: event.target.value } : item,
                  ),
                )
              }
              className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm"
            >
              {ISSM_MAPPING_FIELDS.map((field) => (
                <option key={field.value} value={field.value}>
                  {field.label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
            >
              Remove
            </Button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            setRows((current) => [...current, { external_field: "", issm_field: "ignore" }])
          }
        >
          Add row
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save mappings"}
        </Button>
        {result ? (
          <span className={`text-xs ${result.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
            {result.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}

function IntegrationCard({
  integration,
  canConfigure,
  fieldMappings,
}: {
  integration: AdmissionIntegrationPublic;
  canConfigure: boolean;
  fieldMappings: IntegrationFieldMapping[];
}) {
  const [configResult, configAction, configPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      updateIntegrationConfigAction(formData),
    null,
  );
  const [secretResult, secretAction, secretPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      saveIntegrationSecretsAction(formData),
    null,
  );
  const [testResult, testAction, testPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      testIntegrationAction(formData),
    null,
  );
  const [syncResult, syncAction, syncPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      syncGoogleSheetsAction(formData),
    null,
  );
  const [keyResult, keyAction, keyPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      generateWebsiteApiKeyAction(formData),
    null,
  );

  const provider = integration.provider as AdmissionIntegrationProvider;
  const label = ADMISSION_INTEGRATION_PROVIDER_LABELS[provider] ?? provider;
  const readiness = readinessCopy(integration);

  return (
    <AdmissionsSectionCard
      title={label}
      description={integration.display_name}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <AdmissionsStatusBadge label={readiness.label} tone={toneForStatus(integration.status)} />
          <AdmissionsStatusBadge label={integration.status} tone={toneForStatus(integration.status)} />
        </div>
      }
    >
      <p className="m-0 mb-3 text-sm text-[var(--issm-muted)]">{readiness.detail}</p>
      <div className="grid gap-3 text-sm md:grid-cols-4">
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
            Secrets
          </p>
          <p className="m-0 font-semibold">{integration.secrets_status}</p>
        </div>
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
            Last success
          </p>
          <p className="m-0">{formatDateTime(integration.last_success_at)}</p>
        </div>
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
            Last failure
          </p>
          <p className="m-0">{formatDateTime(integration.last_failure_at)}</p>
        </div>
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
            Error
          </p>
          <p className="m-0">{integration.last_error_summary ?? "—"}</p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-5 gap-2 text-center text-xs">
        <div className="rounded border border-[var(--issm-line)] px-2 py-1">
          <div className="font-bold">{integration.received_count}</div>
          <div className="text-[var(--issm-muted)]">Received</div>
        </div>
        <div className="rounded border border-[var(--issm-line)] px-2 py-1">
          <div className="font-bold">{integration.created_count}</div>
          <div className="text-[var(--issm-muted)]">Created</div>
        </div>
        <div className="rounded border border-[var(--issm-line)] px-2 py-1">
          <div className="font-bold">{integration.duplicate_count}</div>
          <div className="text-[var(--issm-muted)]">Duplicates</div>
        </div>
        <div className="rounded border border-[var(--issm-line)] px-2 py-1">
          <div className="font-bold">{integration.invalid_count}</div>
          <div className="text-[var(--issm-muted)]">Invalid</div>
        </div>
        <div className="rounded border border-[var(--issm-line)] px-2 py-1">
          <div className="font-bold">{integration.failed_count}</div>
          <div className="text-[var(--issm-muted)]">Failed</div>
        </div>
      </div>

      {canConfigure ? (
        <div className="mt-4 space-y-3 border-t border-[var(--issm-line)] pt-3">
          <form action={configAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="integrationId" value={integration.id} />
            <input
              type="hidden"
              name="enabled"
              value={integration.enabled ? "false" : "true"}
            />
            <input
              type="hidden"
              name="status"
              value={integration.enabled ? "DISABLED" : "DISCONNECTED"}
            />
            <Button type="submit" size="sm" variant="outline" disabled={configPending}>
              {integration.enabled ? "Disable" : "Enable"}
            </Button>
            {configResult ? (
              <span
                className={`text-xs ${configResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}
              >
                {configResult.message}
              </span>
            ) : null}
          </form>

          {provider === "META_LEAD_ADS" ? (
            <form action={secretAction} className="grid gap-2 md:grid-cols-3">
              <input type="hidden" name="integrationId" value={integration.id} />
              <input
                name="secret_verify_token"
                type="password"
                placeholder="Verify token"
                className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm"
                autoComplete="off"
              />
              <input
                name="secret_app_secret"
                type="password"
                placeholder="App secret"
                className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm"
                autoComplete="off"
              />
              <input
                name="secret_page_access_token"
                type="password"
                placeholder="Page access token"
                className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm"
                autoComplete="off"
              />
              <Button type="submit" size="sm" disabled={secretPending}>
                {secretPending ? "Saving…" : "Save secrets"}
              </Button>
              {secretResult ? (
                <span className={`text-xs ${secretResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
                  {secretResult.message}
                </span>
              ) : null}
            </form>
          ) : null}

          {provider === "GOOGLE_ADS_LEAD_FORMS" ? (
            <form action={secretAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="integrationId" value={integration.id} />
              <input
                name="secret_webhook_key"
                type="password"
                placeholder="Webhook key"
                className="h-9 min-w-[220px] rounded border border-[var(--issm-border)] px-2 text-sm"
                autoComplete="off"
              />
              <Button type="submit" size="sm" disabled={secretPending}>
                {secretPending ? "Saving…" : "Save webhook key"}
              </Button>
              {secretResult ? (
                <span className={`text-xs ${secretResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
                  {secretResult.message}
                </span>
              ) : null}
            </form>
          ) : null}

          {provider === "GOOGLE_SHEETS" ? (
            <div className="space-y-2">
              <form action={configAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="integrationId" value={integration.id} />
                <input type="hidden" name="enabled" value="true" />
                <input type="hidden" name="status" value="DISCONNECTED" />
                <input
                  type="hidden"
                  name="configJson"
                  id={`sheets-config-${integration.id}`}
                  defaultValue={JSON.stringify({
                    spreadsheet_id:
                      (integration.config as { spreadsheet_id?: string }).spreadsheet_id ?? "",
                    sheet_name:
                      (integration.config as { sheet_name?: string }).sheet_name ?? "Sheet1",
                  })}
                />
                <input
                  name="spreadsheet_id_ui"
                  placeholder="Spreadsheet ID"
                  defaultValue={
                    (integration.config as { spreadsheet_id?: string }).spreadsheet_id ?? ""
                  }
                  className="h-9 min-w-[220px] rounded border border-[var(--issm-border)] px-2 text-sm"
                  onChange={(event) => {
                    const el = document.getElementById(
                      `sheets-config-${integration.id}`,
                    ) as HTMLInputElement | null;
                    if (!el) return;
                    const current = JSON.parse(el.value || "{}") as Record<string, string>;
                    current.spreadsheet_id = event.target.value;
                    el.value = JSON.stringify(current);
                  }}
                />
                <input
                  name="sheet_name_ui"
                  placeholder="Sheet name"
                  defaultValue={
                    (integration.config as { sheet_name?: string }).sheet_name ?? "Sheet1"
                  }
                  className="h-9 w-36 rounded border border-[var(--issm-border)] px-2 text-sm"
                  onChange={(event) => {
                    const el = document.getElementById(
                      `sheets-config-${integration.id}`,
                    ) as HTMLInputElement | null;
                    if (!el) return;
                    const current = JSON.parse(el.value || "{}") as Record<string, string>;
                    current.sheet_name = event.target.value;
                    el.value = JSON.stringify(current);
                  }}
                />
                <Button type="submit" size="sm" variant="outline" disabled={configPending}>
                  Save sheet config
                </Button>
              </form>
              <form action={secretAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="integrationId" value={integration.id} />
                <input
                  name="secret_access_token"
                  type="password"
                  placeholder="OAuth access token"
                  className="h-9 min-w-[220px] rounded border border-[var(--issm-border)] px-2 text-sm"
                  autoComplete="off"
                />
                <Button type="submit" size="sm" disabled={secretPending}>
                  Save token
                </Button>
              </form>
              <form action={syncAction}>
                <input type="hidden" name="integrationId" value={integration.id} />
                <Button type="submit" size="sm" disabled={syncPending}>
                  {syncPending ? "Syncing…" : "Sync Now"}
                </Button>
                {syncResult ? (
                  <span className={`ml-2 text-xs ${syncResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
                    {syncResult.message}
                  </span>
                ) : null}
              </form>
            </div>
          ) : null}

          {provider === "WEBSITE_API" ? (
            <div className="space-y-2 rounded border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3 text-xs text-[var(--issm-muted)]">
              <p className="m-0 font-semibold text-[var(--issm-ink)]">Application Intake API</p>
              <p className="m-0">
                Same API key authenticates{" "}
                <code className="text-[11px]">
                  POST /api/public/admissions/applications/&#123;institutionId&#125;
                </code>
                . See <code className="text-[11px]">docs/admissions-website-application-api.md</code>.
                Channel is stored as WEBSITE (not acquisition source).
              </p>
            </div>
          ) : null}

          {provider === "WEBSITE_API" ? (
            <FieldMappingEditor integrationId={integration.id} initialMappings={fieldMappings} />
          ) : null}

          {provider === "WEBSITE_API" ? (
            <form action={keyAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="integrationId" value={integration.id} />
              <Button type="submit" size="sm" disabled={keyPending}>
                {keyPending ? "Generating…" : "Generate API key"}
              </Button>
              {keyResult?.ok && keyResult.apiKeyOnce ? (
                <code className="rounded bg-[var(--issm-soft)] px-2 py-1 text-xs">
                  {keyResult.apiKeyOnce}
                </code>
              ) : null}
              {keyResult ? (
                <span className={`text-xs ${keyResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
                  {keyResult.message}
                </span>
              ) : null}
            </form>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <form action={testAction}>
              <input type="hidden" name="integrationId" value={integration.id} />
              <Button type="submit" size="sm" variant="outline" disabled={testPending}>
                {testPending ? "Testing…" : "Test Connection"}
              </Button>
            </form>
            <Button asChild size="sm" variant="outline">
              <Link href={`/admissions/integrations/history?integrationId=${integration.id}`}>
                View History
              </Link>
            </Button>
          </div>
          {testResult ? (
            <p className={`m-0 text-xs ${testResult.ok ? "text-[var(--issm-green)]" : "text-amber-800"}`}>
              {testResult.message}
            </p>
          ) : null}
        </div>
      ) : null}
    </AdmissionsSectionCard>
  );
}

export function AdmissionsIntegrationsWorkspace({
  integrations,
  canConfigure,
  configured,
  loadError,
  roleLabel: _roleLabel,
  fieldMappings = {},
}: {
  fieldMappings?: Record<string, IntegrationFieldMapping[]>;
  integrations: AdmissionIntegrationPublic[];
  canConfigure: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const [ensureResult, ensureAction, ensurePending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null) => ensureIntegrationsAction(),
    null,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/integrations/history">Data Intake Monitor</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/imports">Excel / CSV Import</Link>
          </Button>
          {canConfigure ? (
            <form action={ensureAction}>
              <Button type="submit" size="sm" disabled={ensurePending}>
                {ensurePending ? "Ensuring…" : "Ensure providers"}
              </Button>
            </form>
          ) : null}
      </div>

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect Supabase before configuring integrations."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState title="Unable to load integrations" description={loadError} />
      ) : null}
      {ensureResult ? (
        <p className={`text-sm ${ensureResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
          {ensureResult.message}
        </p>
      ) : null}

      <AdmissionsSectionCard
        title="Email & WhatsApp channels"
        description="Outbound messaging providers are managed under Automation → Channels. They are separate from lead-source intake."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/automation/channels">Open channels</Link>
          </Button>
        }
        inset
      >
        <p className="m-0 text-sm text-[var(--issm-muted)]">
          Provider configuration may be deferred for this environment. Deferred channels must not be
          presented as connected until credentials are supplied.
        </p>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Manual Excel / CSV Import"
        description="Reuse the existing bulk import engine. Do not create a second import pipeline."
        actions={
          <Button asChild size="sm">
            <Link href="/admissions/imports">Open Imports</Link>
          </Button>
        }
      >
        <p className="m-0 text-sm text-[var(--issm-muted)]">
          XLSX / XLS / CSV with column mapping, preview, duplicate detection, assignment, and
          import history.
        </p>
      </AdmissionsSectionCard>

      {integrations.length === 0 ? (
        <AdmissionsEmptyState
          title="No integrations configured"
          description={
            canConfigure
              ? "Click Ensure providers to create Meta, Google Ads, Sheets, and Website API cards."
              : "Ask an Admissions Admin to configure lead source integrations."
          }
        />
      ) : (
        <div className="space-y-3">
          {integrations.map((integration) => (
            <IntegrationCard
              key={integration.id}
              integration={integration}
              canConfigure={canConfigure}
              fieldMappings={fieldMappings[integration.id] ?? []}
            />
          ))}
        </div>
      )}
    </div>
  );
}
