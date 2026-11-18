import "server-only";

import { AppError } from "@/lib/errors/app-error";
import {
  isIdentityVisibleToActor,
  resolveDataClass,
  resolveStoredDataClass,
  sameDataClass,
  type DataClass,
} from "@/lib/identity/data-class";
import {
  canReadScopedRecord,
  canWriteScopedRecord,
  type ActorScopeClass,
  type ScopeKind,
} from "@/lib/identity/scope-access";

/**
 * Server-side scope check. Client flags and email suffixes are not authorization.
 * Email is only a fallback when users.data_class has not been stored yet.
 */
export function actorDataClass(input: {
  dataClass?: string | null;
  email?: string | null;
}): DataClass {
  return resolveDataClass(input);
}

export function authoritativeActorDataClass(dataClass?: string | null): DataClass {
  return resolveStoredDataClass(dataClass);
}

/** Throws when a REAL actor touches TEST data, or a TEST actor touches REAL data, or either side is UNKNOWN. */
export function assertSameDataClass(actor: DataClass, record: DataClass): void {
  if (sameDataClass(actor, record)) return;
  throw new AppError("FORBIDDEN", "You don't have permission to perform this action.");
}

/**
 * Throws when a TEST actor attempts to read a non-TEST identity or a non-TEST actor attempts to read a TEST identity.
 */
export function assertIdentityVisibleToActor(
  actor: DataClass,
  record: DataClass,
  isSelf = false,
): void {
  if (isIdentityVisibleToActor(actor, record, isSelf)) return;
  throw new AppError("FORBIDDEN", "You don't have permission to perform this action.");
}

export function assertScopedReadAllowed(input: {
  actorKind: ActorScopeClass;
  actorScopeIds: readonly string[];
  recordScopeId: string | null;
  recordKind: ScopeKind | null;
}): void {
  if (canReadScopedRecord(input)) return;
  throw new AppError("FORBIDDEN", "You don't have permission to perform this action.");
}

export function assertScopedWriteAllowed(input: {
  actorKind: ActorScopeClass;
  actorScopeIds: readonly string[];
  recordScopeId: string | null;
  recordKind: ScopeKind | null;
  requestedScopeId?: string | null;
}): void {
  const decision = canWriteScopedRecord(input);
  if (decision.ok) return;
  throw new AppError("FORBIDDEN", decision.reason);
}
