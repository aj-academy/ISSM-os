"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ComponentProps } from "react";
import { LayoutDashboard, Phone, Trash2, UserPlus } from "lucide-react";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { LeadDeleteDialog } from "@/components/admissions/lead-delete-dialog";
import {
  writeLeadPostCallPending,
  type LeadPostCallPending,
} from "@/components/admissions/lead-list-call-outcome-modal";
import { Button } from "@/components/ui/button";
import {
  callIconColorClassName,
  formatCallTooltip,
  formatWhatsAppTooltip,
  whatsAppIconColorClassName,
  type LeadCallSummary,
  type LeadWhatsAppSummary,
} from "@/lib/admissions/lead-communication-status";
import { normalizePhoneForOutboundLink } from "@/lib/admissions/phone-links";
import { cn } from "@/lib/utils";
import { logLeadChannelInitiationAction } from "@/server/actions/admissions-leads";
import type { AdmissionLeadStatus } from "@/types/admissions";

function createClientRequestId(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function WhatsAppActionIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("h-4 w-4", className)} aria-hidden>
      <path
        fill="currentColor"
        d="M20.5 3.5A11 11 0 0 0 2.1 16.8L1 22.5l5.8-1.1A11 11 0 0 0 20.5 3.5Zm-8.5 17a9.1 9.1 0 0 1-4.6-1.3l-.3-.2-3.4.7.7-3.3-.2-.3A9.1 9.1 0 1 1 12 20.5Zm5-6.8c-.3-.1-1.6-.8-1.8-.9s-.4-.1-.6.1-.7.9-.8 1-.3.2-.6.1a7.4 7.4 0 0 1-2.2-1.4 8.2 8.2 0 0 1-1.5-1.9c-.2-.3 0-.4.1-.6l.4-.5.2-.3a.5.5 0 0 0 0-.5c0-.1-.6-1.4-.8-1.9s-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4 15 15 0 0 0 1.5.6 3.6 3.6 0 0 0 1.7.1 2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.3-.2-.6-.3Z"
      />
    </svg>
  );
}

function ActionIcon({
  title,
  ariaLabel,
  className,
  children,
  ...props
}: ComponentProps<"button"> & { title: string; ariaLabel?: string }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      title={title}
      aria-label={ariaLabel ?? title}
      className={cn("h-8 w-8 shrink-0 px-0", className)}
      {...props}
    >
      {children}
      <span className="sr-only">{ariaLabel ?? title}</span>
    </Button>
  );
}

/**
 * Lead Desk Actions column: Call, WhatsApp, Dashboard, Convert, Delete.
 * Call and WhatsApp icon colours reflect persisted database communication state.
 */
export function LeadDeskRowActions({
  leadId,
  leadLabel,
  institutionId,
  mobile = null,
  status,
  canManageLeads,
  convertedApplicationId,
  timeZone = null,
  callSummary = null,
  whatsappSummary = null,
  onCallInitiated,
  onWhatsAppCompose,
  onArchived,
}: {
  leadId: string;
  leadLabel: string;
  institutionId: string;
  mobile?: string | null;
  status: AdmissionLeadStatus;
  canManageLeads: boolean;
  convertedApplicationId: string | null;
  timeZone?: string | null;
  callSummary?: LeadCallSummary | null;
  whatsappSummary?: LeadWhatsAppSummary | null;
  onCallInitiated?: (leadId: string, summary: LeadCallSummary) => void;
  onWhatsAppCompose?: () => void;
  onArchived?: () => void | Promise<void>;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [callLogging, setCallLogging] = useState(false);
  const callInFlightRef = useRef(false);

  const phoneLink = normalizePhoneForOutboundLink(mobile);
  const canCall = canManageLeads && Boolean(phoneLink);
  const canWhatsApp = canManageLeads && Boolean(phoneLink) && Boolean(onWhatsAppCompose);
  const canDelete = canManageLeads && !convertedApplicationId;
  const canConvert = canManageLeads && !convertedApplicationId && status !== "CONVERTED";
  const dashboardHref = `/admissions/leads/${leadId}`;
  const convertHref = `/admissions/leads/${leadId}#lead-convert`;
  const applicationHref = convertedApplicationId
    ? `/admissions/applications/${convertedApplicationId}`
    : null;

  const callState = callSummary?.state ?? "NONE";
  const whatsappState = whatsappSummary?.state ?? "NONE";
  const callTooltip = formatCallTooltip(callSummary, {
    timeZone,
    unavailable: !phoneLink,
    noPermission: !canManageLeads,
  });
  const whatsAppTooltip = formatWhatsAppTooltip(whatsappSummary, {
    timeZone,
    unavailable: !phoneLink,
    noPermission: !canManageLeads,
  });

  async function handleCallClick() {
    if (!canCall || !phoneLink || callInFlightRef.current) return;
    callInFlightRef.current = true;
    setCallLogging(true);

    const startedAt = Date.now();
    const pending: LeadPostCallPending = {
      leadId,
      institutionId,
      leadLabel,
      leadStatus: status,
      mobile: phoneLink.e164,
      startedAt,
    };
    writeLeadPostCallPending(pending);

    const formData = new FormData();
    formData.set("institutionId", institutionId);
    formData.set("leadId", leadId);
    formData.set("channel", "PHONE");
    formData.set("clientManaged", "true");
    formData.set("clientRequestId", createClientRequestId("phone"));

    try {
      const result = await logLeadChannelInitiationAction(formData);
      if (!result.ok) {
        report({
          ok: false,
          message: result.message || "Could not record call initiation.",
        });
        return;
      }
      const nextSummary: LeadCallSummary = result.delta?.callSummary ?? {
        state: "INITIATED",
        outcome: null,
        occurredAt: new Date(startedAt).toISOString(),
        staffName: null,
      };
      onCallInitiated?.(leadId, nextSummary);
    } catch {
      report({ ok: false, message: "Could not record call initiation." });
    } finally {
      callInFlightRef.current = false;
      setCallLogging(false);
    }
  }

  return (
    <div className="flex flex-nowrap items-center gap-0.5" data-testid="lead-desk-row-actions">
      {canCall && phoneLink ? (
        <Button
          asChild
          size="sm"
          variant="ghost"
          title={callTooltip}
          className={cn(
            "h-8 w-8 shrink-0 px-0",
            callIconColorClassName(callState),
            callLogging && "opacity-70",
          )}
        >
          <a
            href={phoneLink.telHref}
            aria-label={callTooltip}
            data-testid="lead-desk-action-call"
            data-call-state={callState}
            onClick={() => void handleCallClick()}
          >
            <Phone className="h-4 w-4" aria-hidden />
            <span className="sr-only">Call</span>
          </a>
        </Button>
      ) : (
        <ActionIcon
          title={callTooltip}
          ariaLabel={callTooltip}
          disabled
          data-testid="lead-desk-action-call"
          data-call-state={callState}
          className="text-[var(--issm-muted)] opacity-50"
        >
          <Phone className="h-4 w-4" aria-hidden />
        </ActionIcon>
      )}

      {canWhatsApp ? (
        <ActionIcon
          title={whatsAppTooltip}
          ariaLabel={whatsAppTooltip}
          data-testid="lead-desk-action-whatsapp"
          data-whatsapp-state={whatsappState}
          className={whatsAppIconColorClassName(whatsappState)}
          onClick={() => onWhatsAppCompose?.()}
        >
          <WhatsAppActionIcon />
        </ActionIcon>
      ) : (
        <ActionIcon
          title={whatsAppTooltip}
          ariaLabel={whatsAppTooltip}
          disabled
          data-testid="lead-desk-action-whatsapp"
          data-whatsapp-state={whatsappState}
          className="text-[var(--issm-muted)] opacity-50"
        >
          <WhatsAppActionIcon />
        </ActionIcon>
      )}

      <Button
        asChild
        size="sm"
        variant="ghost"
        title="Dashboard"
        className="h-8 w-8 shrink-0 px-0 text-[#2557a7] hover:bg-[#2557a7]/10"
      >
        <Link href={dashboardHref} aria-label="Open lead dashboard">
          <LayoutDashboard className="h-4 w-4" aria-hidden />
          <span className="sr-only">Dashboard</span>
        </Link>
      </Button>
      {applicationHref ? (
        <Button
          asChild
          size="sm"
          variant="ghost"
          title="Open application"
          className="h-8 w-8 shrink-0 px-0 text-[var(--issm-green)] hover:bg-[var(--issm-green)]/10"
        >
          <Link href={applicationHref} aria-label="Open application">
            <UserPlus className="h-4 w-4" aria-hidden />
            <span className="sr-only">Application</span>
          </Link>
        </Button>
      ) : canConvert ? (
        <Button
          asChild
          size="sm"
          variant="ghost"
          title="Convert"
          className="h-8 w-8 shrink-0 px-0 text-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)]"
        >
          <Link href={convertHref} aria-label="Convert lead">
            <UserPlus className="h-4 w-4" aria-hidden />
            <span className="sr-only">Convert</span>
          </Link>
        </Button>
      ) : (
        <ActionIcon title="Convert unavailable" disabled className="text-[var(--issm-muted)]">
          <UserPlus className="h-4 w-4" aria-hidden />
        </ActionIcon>
      )}
      {canDelete ? (
        <ActionIcon
          title="Delete"
          className="text-[var(--issm-danger)] hover:bg-red-50"
          onClick={() => setDeleteOpen(true)}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </ActionIcon>
      ) : null}
      <LeadDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        institutionId={institutionId}
        mode="single"
        leadId={leadId}
        leadLabel={leadLabel}
        onSuccess={async (message) => {
          report({ ok: true, message });
          if (onArchived) {
            await onArchived();
          } else {
            router.refresh();
          }
        }}
      />
    </div>
  );
}
