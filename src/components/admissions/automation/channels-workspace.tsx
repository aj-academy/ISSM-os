"use client";

import { useActionState } from "react";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  ensureCommunicationChannelsAction,
  saveCommunicationChannelAction,
  saveCommunicationChannelSecretsAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import type { AdmissionCommunicationChannelPublic } from "@/server/services/admissions/communications/channels";
import { ADMISSION_COMMUNICATION_CHANNEL_LABELS } from "@/types/admissions";

function ChannelForm({
  channel,
  canManage,
}: {
  channel: AdmissionCommunicationChannelPublic;
  canManage: boolean;
}) {
  const [configResult, configAction, configPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      saveCommunicationChannelAction(formData),
    null,
  );
  const [secretResult, secretAction, secretPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      saveCommunicationChannelSecretsAction(formData),
    null,
  );
  useActionResultToast(configResult);
  useActionResultToast(secretResult);

  const label = ADMISSION_COMMUNICATION_CHANNEL_LABELS[channel.channel];
  const phoneNumberId =
    typeof channel.config.phone_number_id === "string" ? channel.config.phone_number_id : "";
  const wabaId = typeof channel.config.waba_id === "string" ? channel.config.waba_id : "";
  const graphApiVersion =
    typeof channel.config.graph_api_version === "string" ? channel.config.graph_api_version : "v26.0";
  const liveEnabled = channel.config.live_enabled === true || channel.config.live_enabled === "true";
  const fromEmail = typeof channel.config.from_email === "string" ? channel.config.from_email : "";

  return (
    <AdmissionsSectionCard
      title={label}
      description="Non-secret config is visible; secrets are write-only and never returned."
      actions={
        <AdmissionsStatusBadge
          label={channel.enabled ? "Enabled" : "Disabled"}
          tone={channel.enabled ? "success" : "neutral"}
        />
      }
    >
      <div className="mb-3 text-sm text-[var(--issm-muted)]">
        Secrets: {channel.secrets_status}
      </div>
      {canManage ? (
        <div className="space-y-4">
          <form data-issm-confirm="save" action={configAction} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="channel" value={channel.channel} />
            <label className="text-sm">
              Enabled
              <select
                name="enabled"
                defaultValue={channel.enabled ? "true" : "false"}
                className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
              >
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            </label>
            {channel.channel === "WHATSAPP" ? (
              <>
                <label className="text-sm">
                  Phone number ID
                  <Input name="phoneNumberId" defaultValue={phoneNumberId} className="mt-1" />
                </label>
                <label className="text-sm">
                  WABA ID
                  <Input name="wabaId" defaultValue={wabaId} className="mt-1" />
                </label>
                <label className="text-sm">
                  Graph API version
                  <Input name="graphApiVersion" defaultValue={graphApiVersion} className="mt-1" />
                </label>
                <label className="text-sm">
                  Live kill switch (Meta sends)
                  <select
                    name="liveEnabled"
                    defaultValue={liveEnabled ? "true" : "false"}
                    className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
                  >
                    <option value="false">Off — refuse all Meta sends</option>
                    <option value="true">On — allow sends when channel enabled</option>
                  </select>
                </label>
                <p className="md:col-span-2 m-0 text-xs text-[var(--issm-muted)]">
                  Both Channel Enabled and Live must be On before any WhatsApp message is sent. Turning
                  either Off cancels pending WhatsApp jobs. Consent is still required per lead.
                </p>
              </>
            ) : (
              <label className="text-sm">
                From email (display)
                <Input name="fromEmail" defaultValue={fromEmail} className="mt-1" />
              </label>
            )}
            <div className="md:col-span-2">
              <Button type="submit" size="sm" disabled={configPending} loading={configPending} loadingLabel="Saving…">
                Save config
              </Button>
              {configResult ? (
                <p className={`mt-2 text-sm ${configResult.ok ? "text-green-700" : "text-red-700"}`}>
                  {configResult.message}
                </p>
              ) : null}
            </div>
          </form>

          <form data-issm-confirm="save" action={secretAction} className="grid gap-3 md:grid-cols-2 border-t pt-4">
            <input type="hidden" name="channel" value={channel.channel} />
            {channel.channel === "WHATSAPP" ? (
              <>
                <label className="text-sm">
                  Access token
                  <Input name="secret_access_token" type="password" autoComplete="off" className="mt-1" />
                </label>
                <label className="text-sm">
                  Verify token
                  <Input name="secret_verify_token" type="password" autoComplete="off" className="mt-1" />
                </label>
                <label className="text-sm md:col-span-2">
                  App secret (verifies delivery status webhooks)
                  <Input name="secret_app_secret" type="password" autoComplete="off" className="mt-1" />
                </label>
              </>
            ) : (
              <label className="text-sm md:col-span-2">
                Provider API key (optional override)
                <Input name="secret_api_key" type="password" autoComplete="off" className="mt-1" />
              </label>
            )}
            <div className="md:col-span-2">
              <Button type="submit" size="sm" variant="outline" disabled={secretPending} loading={secretPending} loadingLabel="Saving…">
                Save secrets
              </Button>
              {secretResult ? (
                <p className={`mt-2 text-sm ${secretResult.ok ? "text-green-700" : "text-red-700"}`}>
                  {secretResult.message}
                </p>
              ) : null}
            </div>
          </form>
        </div>
      ) : (
        <p className="m-0 text-sm text-[var(--issm-muted)]">Managers only can configure channels.</p>
      )}
    </AdmissionsSectionCard>
  );
}

export function AutomationChannelsWorkspace({
  channels,
  canManage,
}: {
  channels: AdmissionCommunicationChannelPublic[];
  canManage: boolean;
}) {
  const [ensureResult, ensureAction, ensurePending] = useActionState(
    async () => ensureCommunicationChannelsAction(),
    null,
  );
  useActionResultToast(ensureResult);

  return (
    <div className="space-y-5">
      {canManage && channels.length === 0 ? (
        <AdmissionsSectionCard title="Channels" description="Create WhatsApp and Email channel rows.">
          <form data-issm-confirm="save" action={ensureAction}>
            <Button type="submit" disabled={ensurePending} loading={ensurePending} loadingLabel="Creating…">
              Initialize channels
            </Button>
          </form>
          {ensureResult ? (
            <p className={`mt-2 text-sm ${ensureResult.ok ? "text-green-700" : "text-red-700"}`}>
              {ensureResult.message}
            </p>
          ) : null}
        </AdmissionsSectionCard>
      ) : null}

      {channels.length === 0 ? (
        <AdmissionsEmptyState title="No channels" description="Initialize WhatsApp and Email channels to continue." />
      ) : (
        channels.map((channel) => (
          <ChannelForm key={channel.id} channel={channel} canManage={canManage} />
        ))
      )}
    </div>
  );
}
