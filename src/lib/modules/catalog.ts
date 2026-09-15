export const OS_MODULES = ["ACADEMICS", "ADMISSIONS", "PLACEMENTS"] as const;
export type OsModule = (typeof OS_MODULES)[number];

export const MODULE_LABEL: Record<OsModule, string> = {
  ACADEMICS: "Academic Operations",
  ADMISSIONS: "Admissions",
  PLACEMENTS: "Placements",
};

export const MODULE_DESCRIPTION: Record<OsModule, string> = {
  ACADEMICS:
    "Academic structure, students, faculty, timetable, attendance, assessments, marks and academic records.",
  ADMISSIONS:
    "Lead management, counselling, applications, selection and admission workflow.",
  PLACEMENTS:
    "Companies, placement drives, student eligibility, interviews, offers and placement outcomes.",
};

export const MODULE_CTA: Record<OsModule, string> = {
  ACADEMICS: "Enter Academics",
  ADMISSIONS: "Enter Admissions",
  PLACEMENTS: "Enter Placements",
};

export function isOsModule(value: unknown): value is OsModule {
  return typeof value === "string" && (OS_MODULES as readonly string[]).includes(value);
}

export function parseOsModule(value: unknown): OsModule | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return isOsModule(normalized) ? normalized : null;
}
