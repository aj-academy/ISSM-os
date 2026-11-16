import { planMutationToast, type MutationToastPlan } from "@/lib/feedback/mutation-toast";

export type ActionResultLike = {
  ok: boolean;
  message?: string | null;
  partial?: boolean;
  duplicate?: boolean;
  fieldErrors?: Record<string, string>;
};

export function isActionResult(value: unknown): value is ActionResultLike {
  if (!value || typeof value !== "object") return false;
  return typeof (value as { ok?: unknown }).ok === "boolean";
}

/**
 * Plans one toast for a verified action result.
 * Null, void, and objects without a boolean ok are not success.
 * The same result object is not planned twice.
 */
export function decideActionResultToast(
  result: unknown,
  seen: unknown,
  options?: { success?: string; error?: string; partial?: boolean },
): MutationToastPlan | null {
  if (!isActionResult(result)) return null;
  if (seen === result) return null;
  const partial =
    options?.partial === true ||
    result.partial === true ||
    (result.ok === true && result.duplicate === true);
  return planMutationToast(result, {
    success: options?.success,
    error: options?.error,
    partial,
  });
}

/**
 * The first observed value is the render state, including null.
 * It is marked seen and does not toast. Later verified results do.
 */
export function takeActionResultToast(input: {
  result: unknown;
  seen: unknown;
  initialPending: boolean;
  options?: { success?: string; error?: string; partial?: boolean };
}): { plan: MutationToastPlan | null; seen: unknown; initialPending: boolean } {
  if (input.initialPending) {
    return { plan: null, seen: input.result, initialPending: false };
  }
  const plan = decideActionResultToast(input.result, input.seen, input.options);
  if (!plan) return { plan: null, seen: input.seen, initialPending: false };
  return { plan, seen: input.result, initialPending: false };
}
