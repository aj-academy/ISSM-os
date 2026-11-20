import {
  confirmActionFromDataset,
  type ConfirmActionType,
} from "@/lib/feedback/form-confirm";

export type ClickConfirmTarget = {
  tagName?: string;
  type?: string | null;
  disabled?: boolean;
  text?: string | null;
  ariaLabel?: string | null;
  dataAction?: string | null;
  dataIssmClick?: string | null;
  /** data-issm-confirm on the owning form, when this control submits that form. */
  formConfirm?: string | null;
};

function labelOf(target: ClickConfirmTarget) {
  return String(target.ariaLabel || target.text || "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Edit buttons that only open an editor, plus controls explicitly marked
 * data-issm-click. Submit buttons on an already confirmed form are left to
 * the form listener so one operation does not ask twice.
 */
export function clickConfirmKind(target: ClickConfirmTarget): ConfirmActionType | null {
  if (target.disabled) return null;
  const explicit = String(target.dataIssmClick ?? "").trim().toLowerCase();
  if (explicit === "off") return null;
  const formAlreadyConfirms =
    target.type === "submit" &&
    Boolean(target.formConfirm) &&
    target.formConfirm !== "off";
  if (formAlreadyConfirms) return null;

  const marked = confirmActionFromDataset(explicit);
  if (marked) return marked;

  const dataAction = String(target.dataAction ?? "").trim().toUpperCase();
  if (dataAction === "EDIT") return "EDIT";
  const label = labelOf(target);
  if (/^edit\b/i.test(label) && !/column/i.test(label)) return "EDIT";
  return null;
}

export type ClickConfirmResult = "ignored" | "blocked" | "cancelled" | "opened";

export async function handleConfirmedClick(input: {
  kind: ConfirmActionType | null;
  bypass: boolean;
  locked: boolean;
  confirm: (action: ConfirmActionType) => Promise<boolean>;
  preventDefault: () => void;
  stopPropagation: () => void;
  replay: () => void;
}): Promise<ClickConfirmResult> {
  if (!input.kind) return "ignored";
  if (input.bypass) return "ignored";
  input.preventDefault();
  input.stopPropagation();
  if (input.locked) return "blocked";
  const accepted = await input.confirm(input.kind);
  if (!accepted) return "cancelled";
  input.replay();
  return "opened";
}
