import {
  confirmActionFromDataset,
  type ConfirmActionType,
} from "@/lib/feedback/form-confirm";

export type SubmitGuardDataset = {
  issmConfirm?: string;
  issmConfirmBypass?: string;
  issmConfirmLock?: string;
  issmRecord?: string;
  issmConsequence?: string;
};

export type SubmitGuardForm = {
  dataset: SubmitGuardDataset;
  reportValidity: () => boolean;
  requestSubmit: (submitter?: HTMLElement | null) => void;
};

export type SubmitGuardResult = "ignored" | "blocked" | "invalid" | "cancelled" | "submitted";

type SubmitterLike = {
  form?: unknown;
  type?: string;
  tagName?: string;
};

function ownedSubmitter(form: SubmitGuardForm, submitter: EventTarget | null) {
  if (!submitter || typeof submitter !== "object") return null;
  const candidate = submitter as SubmitterLike;
  if (candidate.form && candidate.form !== form) return null;
  const tag = String(candidate.tagName ?? "").toLowerCase();
  const type = String(candidate.type ?? "submit").toLowerCase();
  if (tag === "button" && (type === "submit" || type === "")) return submitter;
  if (tag === "input" && (type === "submit" || type === "image")) return submitter;
  return null;
}

/**
 * Confirms one opted-in form submit.
 * Validation runs before the dialog. Cancel does not submit.
 * A confirmed submit requests the original submitter exactly once.
 */
export async function handleConfirmedFormSubmit(input: {
  form: SubmitGuardForm;
  submitter: EventTarget | null;
  confirm: (request: {
    action: ConfirmActionType;
    recordLabel?: string;
    consequence?: string;
  }) => Promise<boolean>;
  preventDefault: () => void;
  stopPropagation: () => void;
}): Promise<SubmitGuardResult> {
  const action = confirmActionFromDataset(input.form.dataset.issmConfirm);
  if (!action) return "ignored";

  if (input.form.dataset.issmConfirmBypass === "1") {
    delete input.form.dataset.issmConfirmBypass;
    return "ignored";
  }

  input.preventDefault();
  input.stopPropagation();

  if (input.form.dataset.issmConfirmLock === "1") return "blocked";
  if (!input.form.reportValidity()) return "invalid";

  input.form.dataset.issmConfirmLock = "1";
  try {
    const accepted = await input.confirm({
      action,
      recordLabel: input.form.dataset.issmRecord,
      consequence: input.form.dataset.issmConsequence,
    });
    if (!accepted) return "cancelled";

    input.form.dataset.issmConfirmBypass = "1";
    const submitter = ownedSubmitter(input.form, input.submitter) as HTMLElement | null;
    try {
      input.form.requestSubmit(submitter);
    } catch {
      delete input.form.dataset.issmConfirmBypass;
      try {
        input.form.dataset.issmConfirmBypass = "1";
        input.form.requestSubmit();
      } catch {
        delete input.form.dataset.issmConfirmBypass;
      }
    }
    if (input.form.dataset.issmConfirmBypass === "1") {
      delete input.form.dataset.issmConfirmBypass;
    }
    return "submitted";
  } finally {
    delete input.form.dataset.issmConfirmLock;
  }
}
