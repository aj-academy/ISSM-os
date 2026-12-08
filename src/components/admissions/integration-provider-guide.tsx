"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useSyncExternalStore } from "react";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import type { IntegrationHubProviderKey } from "@/lib/admissions/integration-hub-catalog";
import type { AdmissionIntegrationIntakeEvent } from "@/types/admissions";

function useBrowserOrigin() {
  return useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "https://<your-issm-host>",
  );
}

function StepList({ steps }: { steps: string[] }) {
  return (
    <ol className="m-0 list-decimal space-y-2 pl-5 text-sm text-[var(--issm-ink)]">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

function EndpointLine({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 break-all font-mono text-xs text-[var(--issm-ink)]">{value}</p>
    </div>
  );
}

export function IntegrationProviderGuide({
  providerKey,
  institutionId,
}: {
  providerKey: IntegrationHubProviderKey;
  institutionId: string;
}) {
  const origin = useBrowserOrigin();
  const metaUrl = `${origin}/api/webhooks/admissions/meta/${institutionId}`;
  const googleAdsUrl = `${origin}/api/webhooks/admissions/google-ads/${institutionId}`;

  if (providerKey === "META_LEAD_ADS") {
    return (
      <AdmissionsSectionCard
        title="Connection"
        description="Meta sends new leads to ISSM. Credentials are saved on the server and are not shown again."
      >
        <StepList
          steps={[
            "In Meta, open the Facebook Page that owns the lead form and create a Page access token that can read leads.",
            "In the Meta app, copy the app secret. Choose a verify token you will enter both here and in Meta.",
            "Save those three values below. ISSM stores them encrypted and does not display them after saving.",
            `In Meta, set the callback URL to ${metaUrl} and subscribe to leadgen.`,
            "Map any custom form questions, run Test, then turn the connection on.",
            "ISSM stores Meta lead, page, form, ad, ad set, and campaign ids from the webhook and Graph response when Meta provides them. Campaign reporting and Conversions API stay off until separately approved.",
          ]}
        />
        <div className="mt-3">
          <EndpointLine label="Callback URL" value={metaUrl} />
        </div>
      </AdmissionsSectionCard>
    );
  }

  if (providerKey === "GOOGLE_ADS_LEAD_FORMS") {
    return (
      <AdmissionsSectionCard
        title="Connection"
        description="Google Ads posts each lead form submission to ISSM. The lead form key is write-only."
      >
        <StepList
          steps={[
            "In Google Ads, open the lead form and choose webhook delivery.",
            `Set the webhook URL to ${googleAdsUrl}.`,
            "Choose a lead form key in Google Ads, then save the same key below. ISSM never shows it again.",
            "Map extra questions if the form asks for a programme. Standard name, email, and phone are recognized.",
            "Use Google’s send-test action. ISSM records that as a test and does not create a lead. Turn the connection on before live leads.",
            "ISSM stores Google lead, form, campaign, ad group, creative, and click ids (gclid/gbraid/wbraid) when Google sends them. Ads API reporting and conversion feedback stay off until separately approved.",
          ]}
        />
        <div className="mt-3">
          <EndpointLine label="Webhook URL" value={googleAdsUrl} />
        </div>
      </AdmissionsSectionCard>
    );
  }

  if (providerKey === "GOOGLE_SHEETS") {
    return (
      <AdmissionsSectionCard
        title="Connection"
        description="ISSM reads the sheet when you ask it to. Pasting a share link does not connect the sheet."
      >
        <StepList
          steps={[
            "Create a Google service account that can view the spreadsheet, or use a Google access token. There is no Sign in with Google on this screen.",
            "Share the spreadsheet with the service account email.",
            "Enter the spreadsheet ID and the tab name. If you paste a Google Sheets link, ISSM keeps only the ID from it. That does not grant access.",
            "Map columns, then use Test. Test reads the header row only.",
            "Turn the connection on, then use Sync now to import rows. New rows are not imported until the next Sync now.",
          ]}
        />
      </AdmissionsSectionCard>
    );
  }

  if (providerKey === "WEBSITE_API") {
    return (
      <AdmissionsSectionCard
        title="Connection"
        description="Your website posts enquiries to ISSM. The college website address alone does not connect anything."
      >
        <StepList
          steps={[
            "Generate an API key and copy it once. ISSM stores it encrypted and does not show it again.",
            "Give your website developer the endpoint, the key, and the example request below.",
            "Map any field names that differ from the example, then use Test to confirm the key is saved.",
            "Turn the connection on. The first successful post appears as the latest received lead.",
          ]}
        />
      </AdmissionsSectionCard>
    );
  }

  if (providerKey === "SHIKSHA") {
    return (
      <AdmissionsSectionCard
        title="Shiksha partner API"
        description="Proposed contract — configure in QA, keep disabled until partner confirmation."
      >
        <StepList
          steps={[
            "Create a Shiksha connection record (stays disabled by default).",
            "Generate a dedicated API key and copy it once. Never reuse Collegedunia or Website keys.",
            "Map partner course values to ISSM programmes (MBA / PGPM). Unknown courses become programme-neutral leads.",
            "Share the proposed endpoint only after QA proof. Do not enable in Production without approval.",
          ]}
        />
        <p className="m-0 mt-2 text-sm text-[var(--issm-muted)]">
          See <code className="text-xs">docs/admissions-shiksha-lead-api.md</code>. Partner field
          names may change until Shiksha confirms the contract. Hub Test Lead (mock) remains
          available for offline QA.
        </p>
      </AdmissionsSectionCard>
    );
  }

  if (providerKey === "COLLEGEDUNIA") {
    return (
      <AdmissionsSectionCard
        title="Collegedunia partner API"
        description="Collegedunia sends MBA enquiries to ISSM using a dedicated authenticated API endpoint."
      >
        <StepList
          steps={[
            "Review the Collegedunia connection record in ISSM Admissions Integrations.",
            "Generate a dedicated API key if needed and share it securely. ISSM does not redisplay saved keys.",
            "Map the partner MBA course value to the ISSM MBA programme. Unknown courses remain programme-neutral.",
            "Use Activate to control live intake. Check Health and History for receipts; zero leads today does not mean disconnected.",
          ]}
        />
        <p className="m-0 mt-2 text-sm text-[var(--issm-muted)]">
          See <code className="text-xs">docs/admissions-collegedunia-lead-api.md</code> for the
          documented endpoint, authentication header, payload and response contract.
        </p>
      </AdmissionsSectionCard>
    );
  }

  return null;
}

export function WebsiteDeveloperReference({
  institutionId,
  statusLabel,
  latest,
}: {
  institutionId: string;
  statusLabel: string;
  latest: AdmissionIntegrationIntakeEvent | null;
}) {
  const origin = useBrowserOrigin();
  const endpoint = `${origin}/api/public/admissions/leads/${institutionId}`;
  const example = `curl -X POST "${endpoint}" \\
  -H "Content-Type: application/json" \\
  -H "X-ISSM-Lead-Key: YOUR_API_KEY" \\
  -H "Idempotency-Key: web-form-1001" \\
  -d '{
    "full_name": "Asha Rao",
    "mobile": "9876543210",
    "email": "asha@example.com",
    "programme_code": "MBA",
    "message": "Interested in the next intake",
    "request_id": "web-form-1001",
    "form_id": "2313",
    "landing_page": "https://issm.in/",
    "utm_source": "google",
    "consent_given": true
  }'`;

  const payload = latest?.safe_retry_payload ?? {};
  const latestName = [payload.first_name ?? payload.firstName, payload.last_name ?? payload.lastName]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");

  return (
    <AdmissionsSectionCard
      title="Website developer reference"
      description="Your website must POST this JSON. Entering the college website address does not create a connection."
    >
      <div className="space-y-3 text-sm">
        <EndpointLine label="Endpoint" value={`POST ${endpoint}`} />
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Authentication
          </p>
          <p className="m-0 mt-1 text-[var(--issm-ink)]">
            Generate an API key below and give it to your developer once. Send it as{" "}
            <span className="font-mono text-xs">X-ISSM-Lead-Key</span> or{" "}
            <span className="font-mono text-xs">Authorization: Bearer</span>. The key is stored
            encrypted and is not shown again.
          </p>
        </div>
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Required fields
          </p>
          <p className="m-0 mt-1 text-[var(--issm-ink)]">
            Name (<span className="font-mono text-xs">full_name</span>, or{" "}
            <span className="font-mono text-xs">first_name</span> and{" "}
            <span className="font-mono text-xs">last_name</span>) and mobile (10 to 15 digits).
          </p>
        </div>
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Optional fields
          </p>
          <p className="m-0 mt-1 text-[var(--issm-ink)]">
            email, programme_code, programme, offering_code, programme_id, offering_id, message,
            enquiry_summary, request_id, form_id, page. A request id or Idempotency-Key header
            stops the same submission from being stored twice.
          </p>
        </div>
        <div>
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Example request
          </p>
          <pre className="mt-1 overflow-x-auto rounded border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] p-3 font-mono text-[11px] leading-relaxed text-[var(--issm-ink)]">
            {example}
          </pre>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Connection status
            </p>
            <p className="m-0 mt-1 font-semibold text-[var(--issm-ink)]">{statusLabel}</p>
          </div>
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Latest received lead
            </p>
            <p className="m-0 mt-1 text-[var(--issm-ink)]">
              {latest
                ? `${latestName || "Lead"} · ${formatDisplayDateTime(latest.received_at)}`
                : "No lead received yet"}
            </p>
          </div>
        </div>
      </div>
    </AdmissionsSectionCard>
  );
}
