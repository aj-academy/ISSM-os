"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { LayoutDashboard, Trash2, UserPlus } from "lucide-react";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { LeadDeleteDialog } from "@/components/admissions/lead-delete-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AdmissionLeadStatus } from "@/types/admissions";

function ActionIcon({
  title,
  className,
  children,
  ...props
}: ComponentProps<"button"> & { title: string }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      title={title}
      className={cn("h-8 w-8 shrink-0 px-0", className)}
      {...props}
    >
      {children}
      <span className="sr-only">{title}</span>
    </Button>
  );
}

/**
 * Lead Desk Actions column: Dashboard, Convert, Delete only.
 * Follow-up / contact actions live on the Lead Dashboard.
 */
export function LeadDeskRowActions({
  leadId,
  leadLabel,
  institutionId,
  status,
  canManageLeads,
  convertedApplicationId,
  onArchived,
}: {
  leadId: string;
  leadLabel: string;
  institutionId: string;
  status: AdmissionLeadStatus;
  canManageLeads: boolean;
  convertedApplicationId: string | null;
  onArchived?: () => void | Promise<void>;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const canDelete = canManageLeads && !convertedApplicationId;
  const canConvert = canManageLeads && !convertedApplicationId && status !== "CONVERTED";
  const dashboardHref = `/admissions/leads/${leadId}`;
  const convertHref = `/admissions/leads/${leadId}#lead-convert`;
  const applicationHref = convertedApplicationId
    ? `/admissions/applications/${convertedApplicationId}`
    : null;

  return (
    <div className="flex flex-nowrap items-center gap-0.5" data-testid="lead-desk-row-actions">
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
