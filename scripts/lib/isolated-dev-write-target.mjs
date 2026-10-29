/**
 * Fail closed before any database write.
 * The isolated DEV project and the production project are fixed identities.
 * A variable name, filename, or ISSM_ALLOW_DEV_PROVISION flag is not evidence.
 * Connection strings are never included in errors.
 */

export const PRODUCTION_PROJECT_REF = "ulfpefapjpglqrqbmgxp";
export const ISOLATED_DEV_PROJECT_REF = "wfjfqrhrvfxhtehipnwv";

const PROJECT_REF_PATTERN = /[a-z0-9]{20}/gi;

function addRef(refs, value) {
  if (value && /^[a-z0-9]{20}$/i.test(value)) refs.add(value.toLowerCase());
}

/**
 * Project refs visible in a Supabase URL, database URL, or pooler URL.
 * A pooler host alone, with no project ref in the user or host, yields none.
 */
export function projectRefsInConnectionTarget(target) {
  const refs = new Set();
  const value = String(target ?? "");
  if (value.includes(PRODUCTION_PROJECT_REF)) refs.add(PRODUCTION_PROJECT_REF);
  if (value.includes(ISOLATED_DEV_PROJECT_REF)) refs.add(ISOLATED_DEV_PROJECT_REF);

  const apiHost = value.match(/https?:\/\/([a-z0-9]{20})\.supabase\./i);
  addRef(refs, apiHost?.[1]);
  const dbHost = value.match(/db\.([a-z0-9]{20})\.supabase/i);
  addRef(refs, dbHost?.[1]);
  const poolUser = value.match(/postgres\.([a-z0-9]{20})(?::|@)/i);
  addRef(refs, poolUser?.[1]);

  for (const match of value.matchAll(PROJECT_REF_PATTERN)) {
    const candidate = match[0].toLowerCase();
    if (candidate === PRODUCTION_PROJECT_REF || candidate === ISOLATED_DEV_PROJECT_REF) {
      refs.add(candidate);
    }
  }
  return refs;
}

export function assertIsolatedDevDatabaseWrite({ verifiedProjectRef, targets }) {
  if (verifiedProjectRef !== ISOLATED_DEV_PROJECT_REF) {
    throw new Error("refused: verified project identity is not the isolated DEV project");
  }
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error("refused: no connection target to verify");
  }
  for (const target of targets) {
    if (typeof target !== "string" || target.trim() === "") {
      throw new Error("refused: connection target is missing");
    }
    const refs = projectRefsInConnectionTarget(target);
    if (refs.has(PRODUCTION_PROJECT_REF)) {
      throw new Error("refused: connection target is the production project");
    }
    if (refs.size !== 1 || !refs.has(ISOLATED_DEV_PROJECT_REF)) {
      throw new Error("refused: connection target is unverifiable or is not the isolated DEV project");
    }
  }
}

export function isolatedDevDatabaseWriteAllowed(targets) {
  try {
    assertIsolatedDevDatabaseWrite({
      verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
      targets,
    });
    return true;
  } catch {
    return false;
  }
}
