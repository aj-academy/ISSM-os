"use client";

import { useRef, useState, type ComponentProps } from "react";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { Button } from "@/components/ui/button";
import type { ConfirmActionType } from "@/lib/feedback/confirm-copy";

/**
 * Button that opens the global confirm dialog, then submits its form only after Confirm.
 * Prevents double-open while a confirm is in flight.
 */
export function ConfirmSubmitButton({
  action = "SAVE",
  title,
  message,
  recordLabel,
  consequence,
  confirmLabel,
  destructive,
  pending = false,
  loadingLabel = "Saving...",
  children,
  form,
  ...buttonProps
}: {
  action?: ConfirmActionType;
  title?: string;
  message?: string;
  recordLabel?: string;
  consequence?: string;
  confirmLabel?: string;
  destructive?: boolean;
  pending?: boolean;
  loadingLabel?: string;
  children: React.ReactNode;
  form?: string;
} & Omit<ComponentProps<typeof Button>, "type" | "onClick" | "form">) {
  const { confirm } = useIssmConfirm();
  const [asking, setAsking] = useState(false);
  const lockRef = useRef(false);

  return (
    <Button
      {...buttonProps}
      type="submit"
      form={form}
      loading={pending}
      loadingLabel={loadingLabel}
      disabled={buttonProps.disabled || pending || asking}
      onClick={async (event) => {
        if (lockRef.current || pending || asking) return;
        const host =
          event.currentTarget.form ??
          (form ? (document.getElementById(form) as HTMLFormElement | null) : null);
        if (!host) return;

        // Second pass after confirm: allow the native submit (with this submitter).
        if (host.dataset.issmConfirmBypass === "1") {
          delete host.dataset.issmConfirmBypass;
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        if (!host.reportValidity()) return;

        lockRef.current = true;
        setAsking(true);
        try {
          const ok = await confirm({
            action,
            title,
            message,
            recordLabel,
            consequence,
            confirmLabel,
            destructive,
          });
          if (!ok) return;
          host.dataset.issmConfirmBypass = "1";
          try {
            // Pass this submit button so button formAction is honored.
            host.requestSubmit(event.currentTarget);
          } catch {
            delete host.dataset.issmConfirmBypass;
          }
        } finally {
          lockRef.current = false;
          setAsking(false);
        }
      }}
    >
      {children}
    </Button>
  );
}
