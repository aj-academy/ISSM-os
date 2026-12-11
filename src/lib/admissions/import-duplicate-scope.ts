/**
 * Import duplicate scope eligibility (pure).
 * REAL batches may match same-scope or legacy institutional NULL-scope open leads.
 * TEST batches match exact TEST scope only — never NULL, REAL, or other TEST scopes.
 */

export type ImportDuplicateScopeKind = "REAL" | "TEST";

export function isImportDuplicateScopeEligible(input: {
  batchScopeId: string;
  batchScopeKind: ImportDuplicateScopeKind;
  leadScopeId: string | null | undefined;
}): boolean {
  const leadScopeId = input.leadScopeId ?? null;
  if (leadScopeId === input.batchScopeId) return true;
  if (input.batchScopeKind === "REAL" && leadScopeId === null) return true;
  return false;
}
