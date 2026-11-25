"use client";

import { useActionState, type ReactNode } from "react";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

function messageFromUnknown(error: unknown) {
  const raw = error instanceof Error ? error.message.trim() : "";
  if (!raw || raw.length > 160 || /digest|server component/i.test(raw)) {
    return "Unable to save changes. Please try again.";
  }
  return raw;
}

/**
 * Confirms through the existing form listener, then toasts the action result.
 * The server action still enforces permissions. Cancel never calls it.
 */
export function ToastedServerActionForm({
  action,
  success,
  confirm = "save",
  className,
  children,
}: {
  action: (formData: FormData) => Promise<unknown>;
  success: string;
  confirm?: "save" | "update" | "delete";
  className?: string;
  children: ReactNode;
}) {
  const [result, formAction] = useActionState(
    async (_previous: { ok: boolean; message: string } | null, formData: FormData) => {
      try {
        await action(formData);
        return { ok: true, message: success };
      } catch (error) {
        return { ok: false, message: messageFromUnknown(error) };
      }
    },
    null,
  );
  useActionResultToast(result);

  return (
    <form data-issm-confirm={confirm} action={formAction} className={className}>
      {children}
    </form>
  );
}
