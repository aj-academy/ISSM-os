import "server-only";

import {
  escapeLikePattern,
  normalizeOfferingCode,
  resolveApplicationOffering,
  type CodeMapHit,
  type OfferingLookup,
  type OfferingResolution,
  type OfferingResolutionInput,
  type OfferingRow,
} from "@/lib/admissions/offering-resolution";
import { createServiceRoleClient } from "@/server/db/service-role-client";

function buildLookup(institutionId: string, integrationId: string | null): OfferingLookup {
  const service = createServiceRoleClient();

  async function codeMaps(
    mapType: "OFFERING" | "PROGRAMME",
    normalizedCode: string,
  ): Promise<CodeMapHit[]> {
    const { data } = await service
      .from("admission_external_code_maps")
      .select("external_code, integration_id, programme_id, offering_id")
      .eq("institution_id", institutionId)
      .eq("map_type", mapType)
      .eq("active", true)
      .ilike("external_code", escapeLikePattern(normalizedCode));
    const hits: CodeMapHit[] = [];
    for (const row of data ?? []) {
      if (normalizeOfferingCode(row.external_code as string) !== normalizedCode) continue;
      const rowIntegration = (row.integration_id as string | null) ?? null;
      if (rowIntegration && rowIntegration !== integrationId) continue;
      const targetId = (mapType === "OFFERING" ? row.offering_id : row.programme_id) as
        | string
        | null;
      if (!targetId) continue;
      hits.push({ targetId, integrationSpecific: Boolean(rowIntegration) });
    }
    return hits;
  }

  return {
    async findOfferingById(id) {
      const { data } = await service
        .from("admission_program_offerings")
        .select("id, status, code")
        .eq("institution_id", institutionId)
        .eq("id", id)
        .maybeSingle();
      return (data as OfferingRow | null) ?? null;
    },
    async findOfferingsByCode(normalizedCode) {
      const { data } = await service
        .from("admission_program_offerings")
        .select("id, status, code")
        .eq("institution_id", institutionId)
        .not("code", "is", null)
        .ilike("code", escapeLikePattern(normalizedCode));
      return ((data ?? []) as OfferingRow[]).filter(
        (row) => normalizeOfferingCode(row.code) === normalizedCode,
      );
    },
    findOfferingMaps: (code) => codeMaps("OFFERING", code),
    findProgrammeMaps: (code) => codeMaps("PROGRAMME", code),
    async findProgrammeIdsByCode(normalizedCode) {
      const { data } = await service
        .from("programmes")
        .select("id, code")
        .eq("institution_id", institutionId)
        .ilike("code", escapeLikePattern(normalizedCode));
      return (data ?? [])
        .filter((row) => normalizeOfferingCode(row.code as string) === normalizedCode)
        .map((row) => row.id as string);
    },
    async listOpenOfferingsForProgramme(programmeId) {
      const { data } = await service
        .from("admission_program_offerings")
        .select("id, status, code")
        .eq("institution_id", institutionId)
        .eq("programme_id", programmeId)
        .eq("status", "OPEN");
      return (data ?? []) as OfferingRow[];
    },
  };
}

export async function resolveOfferingForInstitution(input: {
  institutionId: string;
  integrationId?: string | null;
  reference: OfferingResolutionInput;
}): Promise<OfferingResolution> {
  return resolveApplicationOffering(
    input.reference,
    buildLookup(input.institutionId, input.integrationId ?? null),
  );
}
