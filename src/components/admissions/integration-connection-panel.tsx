"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  generateCollegeduniaApiKeyAction,
  generateShikshaApiKeyAction,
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
  ADMISSION_PORTAL_PROVIDER_LABELS,
  ADMISSION_PORTAL_PROVIDERS,
  type AdmissionIntegrationProvider,
  type AdmissionPortalProvider,
} from "@/types/admissions";
import type { AdmissionIntegrationPublic } from "@/server/services/admissions/integrations";

function isPortalProvider(provider: string): provider is AdmissionPortalProvider {
  return (ADMISSION_PORTAL_PROVIDERS as readonly string[]).includes(provider);
}

const SECRET_MASK = "••••••••••••";

export function spreadsheetIdFromInput(value: string) {
  const trimmed = value.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match?.[1] ?? trimmed;
}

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
      detail: "Credentials are saved and this connection is turned on.",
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
  return formatDisplayDateTime(date);
}

function SecretField({
  name,
  placeholder,
  configured,
}: {
  name: string;
  placeholder: string;
  configured: boolean;
}) {
  return (
    <input
      name={name}
      type="password"
      placeholder={configured ? SECRET_MASK : placeholder}
      className="h-11 w-full min-w-0 rounded border border-[var(--issm-border)] px-2 text-sm sm:h-9 sm:w-auto sm:min-w-[180px]"
      autoComplete="off"
    />
  );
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

export function FieldMappingEditor({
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
  useActionResultToast(result);
  const cleaned = rows
    .map((row) => ({ external_field: row.external_field.trim(), issm_field: row.issm_field }))
    .filter((row) => row.external_field);

  return (
    <form data-issm-confirm="save"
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
        <Button type="submit" size="sm" disabled={pending} loading={pending} loadingLabel="Saving…">
          Save mappings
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

export function IntegrationConnectionPanel({
  integration,
  canConfigure,
  fieldMappings,
  focus = "all",
}: {
  integration: AdmissionIntegrationPublic;
  canConfigure: boolean;
  fieldMappings: IntegrationFieldMapping[];
  focus?: "all" | "connection" | "test" | "activate";
}) {
  const [configResult, configAction, configPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      updateIntegrationConfigAction(formData),
    null,
  );
  useActionResultToast(configResult);
  const [secretResult, secretAction, secretPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      saveIntegrationSecretsAction(formData),
    null,
  );
  useActionResultToast(secretResult);
  const [testResult, testAction, testPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      testIntegrationAction(formData),
    null,
  );
  useActionResultToast(testResult);
  const [syncResult, syncAction, syncPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      syncGoogleSheetsAction(formData),
    null,
  );
  useActionResultToast(syncResult);
  const [keyResult, keyAction, keyPending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) => {
      if (integration.provider === "COLLEGEDUNIA") {
        return generateCollegeduniaApiKeyAction(formData);
      }
      if (integration.provider === "SHIKSHA") {
        return generateShikshaApiKeyAction(formData);
      }
      return generateWebsiteApiKeyAction(formData);
    },
    null,
  );
  useActionResultToast(keyResult);

  const provider = integration.provider;
  const label =
    ADMISSION_INTEGRATION_PROVIDER_LABELS[provider as AdmissionIntegrationProvider] ??
    ADMISSION_PORTAL_PROVIDER_LABELS[provider as AdmissionPortalProvider] ??
    provider;
  const readiness = readinessCopy(integration);
  const secretsConfigured = integration.secrets_configured === true;
  const portalProvider = isPortalProvider(provider);
  const showConnection = focus === "all" || focus === "connection";
  const showActivate = focus === "all" || focus === "activate";
  const showTest = focus === "all" || focus === "test";
  const showMappings = focus === "all";

  return (
    <AdmissionsSectionCard
      title={label}
      description={integration.display_name}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <AdmissionsStatusBadge label={readiness.label} tone={toneForStatus(integration.status)} />
          {focus === "all" ? (
            <AdmissionsStatusBadge label={integration.status} tone={toneForStatus(integration.status)} />
          ) : null}
        </div>
      }
    >
      <p className="m-0 mb-3 text-sm text-[var(--issm-muted)]">{readiness.detail}</p>
      {showConnection ? (
      <div className="grid gap-3 text-sm md:grid-cols-4">
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
            Credentials
          </p>
          <p className="m-0 font-semibold">
            {secretsConfigured ? SECRET_MASK : integration.secrets_status}
          </p>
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
      ) : null}

      {showConnection ? (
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
          <div className="text-[var(--issm-muted)]">Existing Matches</div>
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
      ) : null}

      {canConfigure ? (
        <div className="mt-4 space-y-3 border-t border-[var(--issm-line)] pt-3">
          {secretsConfigured ? (
            <p className="m-0 text-xs text-[var(--issm-muted)]">
              Secrets are stored securely ({SECRET_MASK}). Enter a new value only to rotate
              credentials — blank fields leave the existing secret unchanged.
            </p>
          ) : null}

          {showActivate ? (
          <form data-issm-confirm="save" action={configAction} className="flex flex-wrap items-end gap-2">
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
              {integration.enabled ? "Turn off" : "Turn on"}
            </Button>
            {configResult ? (
              <span
                className={`text-xs ${configResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}
              >
                {configResult.message}
              </span>
            ) : null}
          </form>
          ) : null}

          {showConnection && provider === "META_LEAD_ADS" ? (
            <form data-issm-confirm="save" action={secretAction} className="grid gap-2 md:grid-cols-3">
              <input type="hidden" name="integrationId" value={integration.id} />
              <SecretField
                name="secret_verify_token"
                placeholder="Verify token"
                configured={secretsConfigured}
              />
              <SecretField
                name="secret_app_secret"
                placeholder="App secret"
                configured={secretsConfigured}
              />
              <SecretField
                name="secret_page_access_token"
                placeholder="Page access token"
                configured={secretsConfigured}
              />
              <Button type="submit" size="sm" disabled={secretPending} loading={secretPending} loadingLabel="Saving…">
                Save
              </Button>
              {secretResult ? (
                <span className={`text-xs ${secretResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
                  {secretResult.message}
                </span>
              ) : null}
            </form>
          ) : null}

          {showConnection && provider === "GOOGLE_ADS_LEAD_FORMS" ? (
            <form data-issm-confirm="save" action={secretAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="integrationId" value={integration.id} />
              <SecretField
                name="secret_webhook_key"
                placeholder="Lead form key"
                configured={secretsConfigured}
              />
              <Button type="submit" size="sm" disabled={secretPending} loading={secretPending} loadingLabel="Saving…">
                Save lead form key
              </Button>
              {secretResult ? (
                <span className={`text-xs ${secretResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
                  {secretResult.message}
                </span>
              ) : null}
            </form>
          ) : null}

          {showConnection && portalProvider ? (
            <form data-issm-confirm="save" action={secretAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="integrationId" value={integration.id} />
              <SecretField
                name="secret_api_key"
                placeholder="API key"
                configured={secretsConfigured}
              />
              <SecretField
                name="secret_webhook_key"
                placeholder="Webhook key"
                configured={secretsConfigured}
              />
              <Button type="submit" size="sm" disabled={secretPending} loading={secretPending} loadingLabel="Saving…">
                Save
              </Button>
              {secretResult ? (
                <span
                  className={`text-xs ${secretResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}
                >
                  {secretResult.message}
                </span>
              ) : null}
            </form>
          ) : null}

          {provider === "GOOGLE_SHEETS" ? (
            <div className="space-y-2">
              {showConnection ? (
              <>
              <p className="m-0 text-xs text-[var(--issm-muted)]">
                A Google Sheet link does not connect this source. ISSM can copy the spreadsheet ID
                out of a link, then reads the tab with a service account or access token saved on
                the server. Nothing is imported until Sync now.
              </p>
              <form data-issm-confirm="save" action={configAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="integrationId" value={integration.id} />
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
                  aria-label="Spreadsheet ID"
                  defaultValue={
                    (integration.config as { spreadsheet_id?: string }).spreadsheet_id ?? ""
                  }
                  className="h-11 w-full min-w-0 rounded border border-[var(--issm-border)] px-2 text-sm sm:h-9 sm:w-auto sm:min-w-[220px]"
                  onChange={(event) => {
                    const spreadsheetId = spreadsheetIdFromInput(event.target.value);
                    if (spreadsheetId !== event.target.value.trim()) {
                      event.target.value = spreadsheetId;
                    }
                    const el = document.getElementById(
                      `sheets-config-${integration.id}`,
                    ) as HTMLInputElement | null;
                    if (!el) return;
                    const current = JSON.parse(el.value || "{}") as Record<string, string>;
                    current.spreadsheet_id = spreadsheetId;
                    el.value = JSON.stringify(current);
                  }}
                />
                <input
                  name="sheet_name_ui"
                  placeholder="Tab name"
                  aria-label="Tab name"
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
                  Save sheet
                </Button>
              </form>
              <form data-issm-confirm="save" action={secretAction} className="flex flex-col gap-2">
                <input type="hidden" name="integrationId" value={integration.id} />
                <label className="text-xs text-[var(--issm-muted)]">
                  Service account JSON
                  <textarea
                    name="secret_service_account_json"
                    rows={4}
                    placeholder={secretsConfigured ? SECRET_MASK : "Paste service account JSON"}
                    autoComplete="off"
                    className="mt-1 w-full rounded border border-[var(--issm-border)] px-2 py-1 font-mono text-xs"
                  />
                </label>
                <div>
                  <Button type="submit" size="sm" disabled={secretPending} loading={secretPending} loadingLabel="Saving…">
                    Save service account
                  </Button>
                </div>
              </form>
              <form data-issm-confirm="save" action={secretAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="integrationId" value={integration.id} />
                <SecretField
                  name="secret_access_token"
                  placeholder="Google access token"
                  configured={secretsConfigured}
                />
                <Button type="submit" size="sm" variant="outline" disabled={secretPending}>
                  Save access token
                </Button>
              </form>
              </>
              ) : null}
              {showTest ? (
              <form data-issm-confirm="save" action={syncAction}>
                <input type="hidden" name="integrationId" value={integration.id} />
                <Button type="submit" size="sm" disabled={syncPending} loading={syncPending} loadingLabel="Syncing…">
                  Sync now
                </Button>
                {syncResult ? (
                  <span className={`ml-2 text-xs ${syncResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
                    {syncResult.message}
                  </span>
                ) : null}
              </form>
              ) : null}
            </div>
          ) : null}

          {showConnection && provider === "WEBSITE_API" ? (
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

          {showMappings && provider === "WEBSITE_API" ? (
            <FieldMappingEditor integrationId={integration.id} initialMappings={fieldMappings} />
          ) : null}

          {showConnection &&
          (provider === "WEBSITE_API" ||
            provider === "COLLEGEDUNIA" ||
            provider === "SHIKSHA") ? (
            <form data-issm-confirm="save" action={keyAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="integrationId" value={integration.id} />
              <Button type="submit" size="sm" disabled={keyPending} loading={keyPending} loadingLabel="Generating…">
                Generate API key
              </Button>
              {keyResult?.ok && keyResult.apiKeyOnce ? (
                <code className="rounded bg-[var(--issm-soft)] px-2 py-1 text-xs">
                  {keyResult.apiKeyOnce}
                </code>
              ) : null}
              {secretsConfigured && !(keyResult?.ok && keyResult.apiKeyOnce) ? (
                <span className="text-xs text-[var(--issm-muted)]">
                  Current key: {SECRET_MASK}
                </span>
              ) : null}
              {keyResult ? (
                <span className={`text-xs ${keyResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
                  {keyResult.message}
                </span>
              ) : null}
              {provider === "COLLEGEDUNIA" || provider === "SHIKSHA" ? (
                <span className="w-full text-xs text-[var(--issm-muted)]">
                  Key generation does not enable the connection. Enable only after QA validation.
                  Dedicated key — never reuse another partner&apos;s credentials.
                </span>
              ) : null}
            </form>
          ) : null}

          {showTest ? (
          <>
          <div className="flex flex-wrap gap-2">
            <form data-issm-confirm="save" action={testAction}>
              <input type="hidden" name="integrationId" value={integration.id} />
              <Button type="submit" size="sm" variant="outline" disabled={testPending} loading={testPending} loadingLabel="Testing…">
                Test Connection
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
          </>
          ) : null}
        </div>
      ) : null}
    </AdmissionsSectionCard>
  );
}
