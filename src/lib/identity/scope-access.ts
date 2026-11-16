/**
 * Scope checks for records that already carry an explicit scope id.
 * A missing scope id is legacy/unclassified. It is readable by REAL actors
 * and is not writable by TEST actors. It is not treated as TEST.
 */

export type ScopeKind = "REAL" | "TEST";

export function canReadScopedRecord(input: {
  actorKind: ScopeKind;
  actorScopeIds: readonly string[];
  recordScopeId: string | null;
  recordKind: ScopeKind | null;
}): boolean {
  if (!input.recordScopeId || !input.recordKind) {
    return input.actorKind === "REAL";
  }
  if (input.actorKind !== input.recordKind) return false;
  if (input.recordKind === "REAL") return input.actorKind === "REAL";
  return input.actorScopeIds.includes(input.recordScopeId);
}

export function canWriteScopedRecord(input: {
  actorKind: ScopeKind;
  actorScopeIds: readonly string[];
  recordScopeId: string | null;
  recordKind: ScopeKind | null;
  requestedScopeId?: string | null;
}): { ok: true } | { ok: false; reason: string } {
  if (input.requestedScopeId && input.recordScopeId && input.requestedScopeId !== input.recordScopeId) {
    return { ok: false, reason: "Submitted scope does not match the record." };
  }
  if (!input.recordScopeId || !input.recordKind) {
    if (input.actorKind === "TEST") {
      return { ok: false, reason: "TEST actors cannot change unclassified institutional records." };
    }
    return { ok: true };
  }
  if (!canReadScopedRecord(input)) {
    return { ok: false, reason: "You don't have permission to perform this action." };
  }
  return { ok: true };
}
