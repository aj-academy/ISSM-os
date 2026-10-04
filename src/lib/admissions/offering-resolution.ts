/**
 * Pure offering-resolution rules shared by the website application API,
 * bulk import and intake-inbox retry. Data access is injected so the
 * resolution order can be unit-tested without a database.
 *
 * Resolution order:
 *   1. offering_id
 *   2. exact normalized admission_program_offerings.code
 *   3. admission_external_code_maps (map_type = OFFERING)
 *   4. programme_code -> external PROGRAMME map (or programmes.code) -> exactly one OPEN offering
 *   5. otherwise AMBIGUOUS / FAILED_MAPPING / INVALID
 */

export type OfferingRow = { id: string; status: string; code?: string | null };

export type CodeMapHit = { targetId: string; integrationSpecific: boolean };

export interface OfferingLookup {
  findOfferingById(id: string): Promise<OfferingRow | null>;
  /** Offerings whose normalized code equals the (already normalized) code. */
  findOfferingsByCode(normalizedCode: string): Promise<OfferingRow[]>;
  /** Active OFFERING external maps matching the normalized external code. */
  findOfferingMaps(normalizedCode: string): Promise<CodeMapHit[]>;
  /** Active PROGRAMME external maps matching the normalized external code. */
  findProgrammeMaps(normalizedCode: string): Promise<CodeMapHit[]>;
  /** Programme ids whose normalized programmes.code equals the code. */
  findProgrammeIdsByCode(normalizedCode: string): Promise<string[]>;
  listOpenOfferingsForProgramme(programmeId: string): Promise<OfferingRow[]>;
}

export type OfferingResolutionInput = {
  offeringId?: string | null;
  offeringCode?: string | null;
  programmeCode?: string | null;
};

export type OfferingResolutionVia =
  | "OFFERING_ID"
  | "OFFERING_CODE"
  | "EXTERNAL_OFFERING_MAP"
  | "PROGRAMME";

export type OfferingResolution =
  | { ok: true; offeringId: string; via: OfferingResolutionVia }
  | {
      ok: false;
      result: "INVALID" | "FAILED_MAPPING" | "AMBIGUOUS";
      reason: string;
    };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

/** Matches the DB unique index expression lower(btrim(code)). */
export function normalizeOfferingCode(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

/** Escapes LIKE/ILIKE wildcards so a code is matched literally. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function failed(
  result: "INVALID" | "FAILED_MAPPING" | "AMBIGUOUS",
  reason: string,
): OfferingResolution {
  return { ok: false, result, reason };
}

/** Prefer integration-specific maps; returns distinct target ids. */
export function pickMapTargets(hits: CodeMapHit[]): string[] {
  const specific = hits.filter((hit) => hit.integrationSpecific);
  const pool = specific.length > 0 ? specific : hits;
  return [...new Set(pool.map((hit) => hit.targetId))];
}

export async function resolveApplicationOffering(
  input: OfferingResolutionInput,
  lookup: OfferingLookup,
): Promise<OfferingResolution> {
  const offeringId = String(input.offeringId ?? "").trim();
  const offeringCode = normalizeOfferingCode(input.offeringCode);
  const programmeCode = normalizeOfferingCode(input.programmeCode);

  if (offeringId) {
    if (!isUuid(offeringId)) return failed("INVALID", "INVALID_OFFERING_ID");
    const row = await lookup.findOfferingById(offeringId);
    if (!row || row.status !== "OPEN") {
      return failed("FAILED_MAPPING", "UNKNOWN_OR_CLOSED_OFFERING");
    }
    return { ok: true, offeringId: row.id, via: "OFFERING_ID" };
  }

  if (offeringCode) {
    const byCode = await lookup.findOfferingsByCode(offeringCode);
    if (byCode.length > 1) return failed("AMBIGUOUS", "AMBIGUOUS_OFFERING_CODE");
    if (byCode.length === 1) {
      const row = byCode[0]!;
      if (row.status !== "OPEN") return failed("FAILED_MAPPING", "OFFERING_NOT_OPEN");
      return { ok: true, offeringId: row.id, via: "OFFERING_CODE" };
    }

    const targets = pickMapTargets(await lookup.findOfferingMaps(offeringCode));
    if (targets.length > 1) return failed("AMBIGUOUS", "AMBIGUOUS_OFFERING_MAP");
    if (targets.length === 1) {
      const row = await lookup.findOfferingById(targets[0]!);
      if (!row || row.status !== "OPEN") return failed("FAILED_MAPPING", "OFFERING_NOT_OPEN");
      return { ok: true, offeringId: row.id, via: "EXTERNAL_OFFERING_MAP" };
    }

    if (!programmeCode) return failed("FAILED_MAPPING", "UNKNOWN_OFFERING_CODE");
  }

  if (programmeCode) {
    let programmeIds = pickMapTargets(await lookup.findProgrammeMaps(programmeCode));
    if (programmeIds.length === 0) {
      programmeIds = [...new Set(await lookup.findProgrammeIdsByCode(programmeCode))];
    }
    if (programmeIds.length > 1) return failed("AMBIGUOUS", "AMBIGUOUS_PROGRAMME_CODE");
    if (programmeIds.length === 0) return failed("FAILED_MAPPING", "UNKNOWN_PROGRAMME");

    const open = await lookup.listOpenOfferingsForProgramme(programmeIds[0]!);
    if (open.length === 0) return failed("FAILED_MAPPING", "NO_OPEN_OFFERING");
    if (open.length > 1) return failed("AMBIGUOUS", "AMBIGUOUS_PROGRAMME_OFFERING");
    return { ok: true, offeringId: open[0]!.id, via: "PROGRAMME" };
  }

  return failed("INVALID", "MISSING_OFFERING");
}
