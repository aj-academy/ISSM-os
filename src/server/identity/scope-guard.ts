import "server-only";

import { AppError } from "@/lib/errors/app-error";
import {
  resolveDataClass,
  sameDataClass,
  type DataClass,
} from "@/lib/identity/data-class";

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

/** Throws when a REAL actor touches TEST data, or a TEST actor touches REAL data. */
export function assertSameDataClass(actor: DataClass, record: DataClass): void {
  if (sameDataClass(actor, record)) return;
  throw new AppError("FORBIDDEN", "You don't have permission to perform this action.");
}
