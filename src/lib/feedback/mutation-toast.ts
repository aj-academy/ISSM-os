import { academicFeedbackMessage } from "@/components/academic/academic-toast";

export type MutationToastTone = "success" | "error" | "warning";

export type MutationToastPlan = {
  tone: MutationToastTone;
  message: string;
};

/**
 * Chooses one toast after a mutation finishes.
 * A missing result is a failure. Success is never planned before ok is true.
 */
export function planMutationToast(
  result: { ok: boolean; message?: string | null } | null,
  options?: {
    success?: string;
    error?: string;
    partial?: boolean;
  },
): MutationToastPlan {
  const success = options?.success ?? "Changes saved successfully.";
  const error = options?.error ?? "Unable to save changes. Please try again.";
  if (!result) return { tone: "error", message: error };
  if (options?.partial) {
    return {
      tone: "warning",
      message: academicFeedbackMessage(result.message, error),
    };
  }
  if (result.ok) {
    const message = String(result.message ?? "").trim();
    return {
      tone: "success",
      message: message && message.length <= 160 ? message : success,
    };
  }
  return {
    tone: "error",
    message: academicFeedbackMessage(result.message, error),
  };
}
