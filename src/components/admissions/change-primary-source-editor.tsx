"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsField,
  AdmissionsModal,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import {
  changeLeadPrimarySourceAction,
  type AdmissionsLeadSourcesActionResult,
} from "@/server/actions/admissions-lead-sources";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import { cn } from "@/lib/utils";

export type PrimarySourceChangeSuccess = {
  leadId: string;
  sourceId: string;
  sourceName: string;
};

/**
 * Pencil → modal: manually change primary source (Lead Desk / admin).
 * On success, calls onSuccess so the table can update the label immediately.
 */
export function ChangePrimarySourceEditor({
  leadId,
  institutionId,
  sources,
  currentSourceId = "",
  currentLabel = null,
  className,
  compact = false,
  onSuccess,
  refreshOnSuccess = true,
}: {
  leadId: string;
  institutionId: string;
  sources: AdmissionLeadSourceOption[];
  currentSourceId?: string;
  currentLabel?: string | null;
  className?: string;
  compact?: boolean;
  onSuccess?: (payload: PrimarySourceChangeSuccess) => void;
  /** Set false when parent applies optimistic UI and will refresh later. */
  refreshOnSuccess?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const activeSources = sources.filter((row) => row.is_active !== false);
  const [result, formAction, pending] = useActionState(
    async (_prev: AdmissionsLeadSourcesActionResult | null, formData: FormData) => {
      const next = await changeLeadPrimarySourceAction(formData);
      if (next.ok) {
        const sourceId = next.sourceId ?? String(formData.get("newSourceId") ?? "");
        const sourceName =
          next.sourceName ??
          activeSources.find((row) => row.id === sourceId)?.name ??
          currentLabel ??
          "Source";
        onSuccess?.({
          leadId,
          sourceId,
          sourceName,
        });
        setOpen(false);
        if (refreshOnSuccess) router.refresh();
      }
      return next;
    },
    null,
  );
  useActionResultToast(result);

  if (!leadId) return null;

  return (
    <div className={cn("inline-flex shrink-0 items-center", className)}>
      <button
        type="button"
        className={cn(
          "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border border-[var(--issm-brand)]/30 bg-[var(--issm-brand-soft)] text-[var(--issm-brand)] transition-colors hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)]",
          compact && "h-6 w-6",
        )}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        aria-label={currentLabel ? `Change primary source ${currentLabel}` : "Change primary source"}
        title="Change primary source"
        data-testid="edit-primary-source"
      >
        <Pencil
          className="h-3.5 w-3.5 fill-[var(--issm-brand)] stroke-[var(--issm-brand)]"
          aria-hidden
        />
      </button>

      <AdmissionsModal
        open={open}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        title="Change primary source"
        description="Updates the Source shown in the lead list. Previous sources stay in Source Intelligence as Secondary. Change is audited with your name and time."
        size="sm"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form={`change-primary-source-${leadId}`}
              size="sm"
              disabled={pending || activeSources.length === 0}
              loading={pending}
              loadingLabel="Saving…"
            >
              Save
            </Button>
          </div>
        }
      >
        <form
          id={`change-primary-source-${leadId}`}
          action={formAction}
          className="space-y-3"
          data-issm-confirm="save"
        >
          <input type="hidden" name="institutionId" value={institutionId} />
          <input type="hidden" name="leadId" value={leadId} />
          {activeSources.length === 0 ? (
            <p className="m-0 text-sm text-[var(--issm-muted)]">
              No active lead sources are configured. Add sources in Admissions Settings.
            </p>
          ) : (
            <>
              {currentLabel ? (
                <p className="m-0 text-xs text-[var(--issm-muted)]">
                  Current primary:{" "}
                  <span className="font-semibold text-[var(--issm-ink)]">{currentLabel}</span>
                </p>
              ) : null}
              <AdmissionsField id={`newSourceId-${leadId}`} label="New primary source" required>
                <select
                  id={`newSourceId-${leadId}`}
                  name="newSourceId"
                  required
                  className={admissionsControlClassName}
                  defaultValue={currentSourceId || ""}
                  disabled={pending}
                >
                  <option value="" disabled>
                    Select source
                  </option>
                  {activeSources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id={`source-reason-${leadId}`} label="Reason" required>
                <Input
                  id={`source-reason-${leadId}`}
                  name="reason"
                  required
                  minLength={3}
                  placeholder="Why is primary source changing?"
                  disabled={pending}
                />
              </AdmissionsField>
            </>
          )}
          {result && !result.ok ? (
            <p className="m-0 text-xs font-semibold text-[var(--issm-danger)]" role="alert">
              {result.message}
            </p>
          ) : null}
        </form>
      </AdmissionsModal>
    </div>
  );
}
