/**
 * Standardized confirmation copy for ISSM mutation UX.
 * Confirmation is UX only — server authz/validation remain authoritative.
 */

export const CONFIRM_ACTIONS = [
  "SAVE",
  "EDIT",
  "UPDATE",
  "DELETE",
  "BULK_DELETE",
  "CUSTOM",
] as const;

export type ConfirmActionType = (typeof CONFIRM_ACTIONS)[number];

const DEFAULT_MESSAGES: Record<Exclude<ConfirmActionType, "CUSTOM">, string> = {
  SAVE: "Are you sure you want to save these changes?",
  EDIT: "Are you sure you want to edit this record?",
  UPDATE: "Are you sure you want to update this information?",
  DELETE: "Are you sure you want to delete this record?",
  BULK_DELETE: "Are you sure you want to delete these selected records?",
};

const DEFAULT_TITLES: Record<Exclude<ConfirmActionType, "CUSTOM">, string> = {
  SAVE: "Save changes?",
  EDIT: "Edit record?",
  UPDATE: "Update information?",
  DELETE: "Delete record?",
  BULK_DELETE: "Delete selected records?",
};

export function confirmTitleFor(
  action: ConfirmActionType,
  customTitle?: string,
): string {
  if (customTitle?.trim()) return customTitle.trim();
  if (action === "CUSTOM") return "Confirm action?";
  return DEFAULT_TITLES[action];
}

export function confirmMessageFor(
  action: ConfirmActionType,
  options?: {
    customMessage?: string;
    recordLabel?: string;
    consequence?: string;
  },
): string {
  if (options?.customMessage?.trim()) return options.customMessage.trim();
  const base =
    action === "CUSTOM"
      ? "Are you sure you want to continue?"
      : DEFAULT_MESSAGES[action];
  const parts = [base];
  if (options?.recordLabel?.trim()) {
    parts.push(`Record: ${options.recordLabel.trim()}`);
  }
  if (options?.consequence?.trim()) {
    parts.push(options.consequence.trim());
  }
  return parts.join(" ");
}

export function confirmButtonLabelFor(
  action: ConfirmActionType,
  customLabel?: string,
): string {
  if (customLabel?.trim()) return customLabel.trim();
  switch (action) {
    case "SAVE":
      return "Save";
    case "EDIT":
      return "Continue";
    case "UPDATE":
      return "Update";
    case "DELETE":
    case "BULK_DELETE":
      return "Delete";
    default:
      return "Confirm";
  }
}

export function isDestructiveConfirmAction(action: ConfirmActionType): boolean {
  return action === "DELETE" || action === "BULK_DELETE";
}
