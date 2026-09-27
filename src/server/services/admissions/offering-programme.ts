/**
 * `admission_program_offerings` has no display name of its own; the programme
 * label lives on `programmes` (code, name) via `admission_program_offerings.programme_id`.
 */
export const OFFERING_PROGRAMME_SELECT = "programmes ( code, name )";

type ProgrammeLabelRow = { code?: string | null; name?: string | null };
export type OfferingProgrammeRow = {
  programmes?: ProgrammeLabelRow | ProgrammeLabelRow[] | null;
};

export type OfferingProgrammeEmbed = OfferingProgrammeRow | OfferingProgrammeRow[] | null | undefined;

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function offeringProgrammeLabel(embed: OfferingProgrammeEmbed): {
  code: string | null;
  name: string | null;
} {
  const programme = first(first(embed)?.programmes);
  return {
    code: programme?.code ?? null,
    name: programme?.name ?? null,
  };
}
