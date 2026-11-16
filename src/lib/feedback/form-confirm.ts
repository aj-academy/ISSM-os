import type { ConfirmActionType } from "@/lib/feedback/confirm-copy";

export type { ConfirmActionType };

const KINDS: Record<string, ConfirmActionType> = {
  save: "SAVE",
  create: "SAVE",
  edit: "EDIT",
  update: "UPDATE",
  delete: "DELETE",
  bulk: "BULK_DELETE",
};

/** Maps a form's data-issm-confirm value to the shared copy. Unknown values are not confirmed. */
export function confirmActionFromDataset(value: string | null | undefined): ConfirmActionType | null {
  const key = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!key || key === "off") return null;
  return KINDS[key] ?? null;
}
