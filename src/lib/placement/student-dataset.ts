export const PLACEMENT_CAMPUSES = ["ALU", "MUST"] as const;
export const PLACEMENT_YEARS = ["First Year", "Second Year"] as const;
export const PLACEMENT_SPECIALIZATIONS = [
  "Finance",
  "Marketing",
  "HR",
  "Systems",
  "Logistics",
] as const;
export const PLACEMENT_SECTIONS = ["Alpha", "Beta", "Delta", "Gamma", "Epsilon"] as const;
export const PLACEMENT_MATCH_STATUSES = [
  "MATCHED",
  "UNMATCHED",
  "NEEDS_REVIEW",
  "INVALID",
] as const;

export type PlacementCampus = (typeof PLACEMENT_CAMPUSES)[number];
export type PlacementYear = (typeof PLACEMENT_YEARS)[number];
export type PlacementSpecialization = (typeof PLACEMENT_SPECIALIZATIONS)[number];
export type PlacementSection = (typeof PLACEMENT_SECTIONS)[number];
export type PlacementMatchStatus = (typeof PLACEMENT_MATCH_STATUSES)[number];

export type PlacementStudentFieldKey =
  | "name"
  | "campus"
  | "year"
  | "specialization"
  | "section"
  | "tenthPercentage"
  | "twelfthPercentage"
  | "ugDegree"
  | "ugCollege"
  | "ugCgpa"
  | "ugPercentage"
  | "mbaSemester1"
  | "mbaSemester2"
  | "mbaSemester3"
  | "mbaSemester4";

export type PlacementStudentField = {
  key: PlacementStudentFieldKey;
  label: string;
  kind: "text" | "campus" | "year" | "specialization" | "section" | "percent" | "cgpa";
  aliases: string[];
};

export const PLACEMENT_STUDENT_FIELDS: PlacementStudentField[] = [
  { key: "name", label: "Name", kind: "text", aliases: ["name", "student name", "full name"] },
  { key: "campus", label: "Campus", kind: "campus", aliases: ["campus"] },
  { key: "year", label: "Year", kind: "year", aliases: ["year", "year of study"] },
  {
    key: "specialization",
    label: "Specialization",
    kind: "specialization",
    aliases: ["specialization", "spl", "specialisation"],
  },
  {
    key: "section",
    label: "Section",
    kind: "section",
    aliases: ["section", "class / section", "class/section", "class section"],
  },
  {
    key: "tenthPercentage",
    label: "10th Percentage",
    kind: "percent",
    aliases: ["10th percentage", "sslc %", "sslc", "10th %", "10th"],
  },
  {
    key: "twelfthPercentage",
    label: "12th Percentage",
    kind: "percent",
    aliases: ["12th percentage", "hsc %", "hsc", "12th %", "12th"],
  },
  { key: "ugDegree", label: "UG Degree", kind: "text", aliases: ["ug degree", "ug course"] },
  { key: "ugCollege", label: "UG College", kind: "text", aliases: ["ug college"] },
  { key: "ugCgpa", label: "UG CGPA", kind: "cgpa", aliases: ["ug cgpa", "cgpa"] },
  { key: "ugPercentage", label: "UG Percentage", kind: "percent", aliases: ["ug percentage", "ug %"] },
  { key: "mbaSemester1", label: "MBA Semester 1", kind: "percent", aliases: ["mba semester 1", "sem 1"] },
  { key: "mbaSemester2", label: "MBA Semester 2", kind: "percent", aliases: ["mba semester 2", "sem 2"] },
  { key: "mbaSemester3", label: "MBA Semester 3", kind: "percent", aliases: ["mba semester 3", "sem 3"] },
  { key: "mbaSemester4", label: "MBA Semester 4", kind: "percent", aliases: ["mba semester 4", "sem 4"] },
];

export type PlacementQualificationInput = {
  name: string;
  campus: string;
  year: string;
  specialization: string;
  section: string;
  tenthPercentage: string;
  twelfthPercentage: string;
  ugDegree: string;
  ugCollege: string;
  ugCgpa: string;
  ugPercentage: string;
  mbaSemester1: string;
  mbaSemester2: string;
  mbaSemester3: string;
  mbaSemester4: string;
  registerNumber?: string;
  officialEmail?: string;
};

export type NormalizedQualification = {
  name: string;
  campus: PlacementCampus | null;
  year: PlacementYear | null;
  specialization: PlacementSpecialization | null;
  section: PlacementSection | null;
  tenthPercentage: number | null;
  twelfthPercentage: number | null;
  ugDegree: string | null;
  ugCollege: string | null;
  ugCgpa: number | null;
  ugPercentage: number | null;
  mbaSemester1: number | null;
  mbaSemester2: number | null;
  mbaSemester3: number | null;
  mbaSemester4: number | null;
  registerNumber: string | null;
  officialEmail: string | null;
  errors: string[];
};

export type AcademicIdentity = {
  studentId: string;
  fullName: string;
  registerNumber: string;
  officialEmail: string;
  campus: PlacementCampus | null;
  recordKind?: "academic" | "placement";
};

export type MatchDecision = {
  status: PlacementMatchStatus;
  studentId: string | null;
  errors: string[];
};

export type QualificationFilter = {
  name: string;
  campuses: PlacementCampus[];
  campusNotSet: boolean;
  years: PlacementYear[];
  specializations: PlacementSpecialization[];
  sections: PlacementSection[];
  tenthPercentage: number | null;
  twelfthPercentage: number | null;
  ugDegree: string;
  ugCollege: string;
  ugCgpa: number | null;
  ugPercentage: number | null;
  mbaSemester1: number | null;
  mbaSemester2: number | null;
  mbaSemester3: number | null;
  mbaSemester4: number | null;
};

export type ConsolidatedStudent = {
  studentId: string;
  name: string;
  campus: PlacementCampus | null;
  year: PlacementYear | null;
  specialization: PlacementSpecialization | null;
  section: PlacementSection | null;
  tenthPercentage: number | null;
  twelfthPercentage: number | null;
  ugDegree: string | null;
  ugCollege: string | null;
  ugCgpa: number | null;
  ugPercentage: number | null;
  mbaSemester1: number | null;
  mbaSemester2: number | null;
  mbaSemester3: number | null;
  mbaSemester4: number | null;
};

export function emptyQualificationInput(): PlacementQualificationInput {
  return {
    name: "",
    campus: "",
    year: "",
    specialization: "",
    section: "",
    tenthPercentage: "",
    twelfthPercentage: "",
    ugDegree: "",
    ugCollege: "",
    ugCgpa: "",
    ugPercentage: "",
    mbaSemester1: "",
    mbaSemester2: "",
    mbaSemester3: "",
    mbaSemester4: "",
  };
}

export function emptyQualificationFilter(): QualificationFilter {
  return {
    name: "",
    campuses: [],
    campusNotSet: false,
    years: [],
    specializations: [],
    sections: [],
    tenthPercentage: null,
    twelfthPercentage: null,
    ugDegree: "",
    ugCollege: "",
    ugCgpa: null,
    ugPercentage: null,
    mbaSemester1: null,
    mbaSemester2: null,
    mbaSemester3: null,
    mbaSemester4: null,
  };
}

function compact(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function token(value: string) {
  return compact(value).toLowerCase();
}

export function resolveCampusFromInstitutionShortName(shortName: string | null | undefined) {
  const value = token(shortName ?? "");
  if (value === "alu") return "ALU" as const;
  if (value === "must") return "MUST" as const;
  return null;
}

export function placementCampusLabel(campus: PlacementCampus | null) {
  return campus ?? "Not Set";
}

/** Academic fetch inserts an unassigned campus and does not replace ALU or MUST. */
export function qualificationCampusAfterAcademicFetch(existing: PlacementCampus | null | undefined) {
  return existing === "ALU" || existing === "MUST" ? existing : null;
}

export function normalizeCampus(value: string) {
  const text = token(value);
  if (!text) return { campus: null as PlacementCampus | null, invalid: false };
  if (text === "alu") return { campus: "ALU" as const, invalid: false };
  if (text === "must") return { campus: "MUST" as const, invalid: false };
  return { campus: null, invalid: true };
}

function normalizeChoice<T extends string>(value: string, allowed: readonly T[]) {
  const text = token(value);
  if (!text) return { value: null as T | null, invalid: false };
  const match = allowed.find((item) => item.toLowerCase() === text);
  return match ? { value: match, invalid: false } : { value: null, invalid: true };
}

function normalizeNumber(value: string, max: number) {
  const text = compact(value).replace(/%$/, "");
  if (!text) return { value: null as number | null, invalid: false };
  if (!/^\d+(\.\d+)?$/.test(text)) return { value: null, invalid: true };
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) return { value: null, invalid: true };
  return { value: parsed, invalid: false };
}

export function normalizeQualification(input: PlacementQualificationInput): NormalizedQualification {
  const errors: string[] = [];
  const name = compact(input.name);
  if (!name) errors.push("Name is missing");
  const campus = normalizeCampus(input.campus);
  if (!compact(input.campus)) errors.push("Campus is missing");
  else if (campus.invalid) errors.push("Campus is not recognized");
  const year = normalizeChoice(input.year, PLACEMENT_YEARS);
  if (year.invalid) errors.push("Year is not recognized");
  const specialization = normalizeChoice(input.specialization, PLACEMENT_SPECIALIZATIONS);
  if (specialization.invalid) errors.push("Specialization is not recognized");
  const section = normalizeChoice(input.section, PLACEMENT_SECTIONS);
  if (section.invalid) errors.push("Section is not recognized");
  const numbers = {
    tenthPercentage: normalizeNumber(input.tenthPercentage, 100),
    twelfthPercentage: normalizeNumber(input.twelfthPercentage, 100),
    ugCgpa: normalizeNumber(input.ugCgpa, 10),
    ugPercentage: normalizeNumber(input.ugPercentage, 100),
    mbaSemester1: normalizeNumber(input.mbaSemester1, 100),
    mbaSemester2: normalizeNumber(input.mbaSemester2, 100),
    mbaSemester3: normalizeNumber(input.mbaSemester3, 100),
    mbaSemester4: normalizeNumber(input.mbaSemester4, 100),
  };
  if (numbers.tenthPercentage.invalid) errors.push("Invalid percentage");
  if (numbers.twelfthPercentage.invalid) errors.push("Invalid percentage");
  if (numbers.ugCgpa.invalid) errors.push("UG CGPA is invalid");
  if (numbers.ugPercentage.invalid) errors.push("Invalid percentage");
  if (numbers.mbaSemester1.invalid) errors.push("Invalid percentage");
  if (numbers.mbaSemester2.invalid) errors.push("Invalid percentage");
  if (numbers.mbaSemester3.invalid) errors.push("Invalid percentage");
  if (numbers.mbaSemester4.invalid) errors.push("Invalid percentage");

  return {
    name,
    campus: campus.campus,
    year: year.value,
    specialization: specialization.value,
    section: section.value,
    tenthPercentage: numbers.tenthPercentage.value,
    twelfthPercentage: numbers.twelfthPercentage.value,
    ugDegree: compact(input.ugDegree) || null,
    ugCollege: compact(input.ugCollege) || null,
    ugCgpa: numbers.ugCgpa.value,
    ugPercentage: numbers.ugPercentage.value,
    mbaSemester1: numbers.mbaSemester1.value,
    mbaSemester2: numbers.mbaSemester2.value,
    mbaSemester3: numbers.mbaSemester3.value,
    mbaSemester4: numbers.mbaSemester4.value,
    registerNumber: compact(input.registerNumber ?? "") || null,
    officialEmail: token(input.officialEmail ?? "") || null,
    errors,
  };
}

function inCampusScope(identity: AcademicIdentity, campus: PlacementCampus) {
  return identity.campus === campus;
}

export function matchQualification(
  input: PlacementQualificationInput,
  identities: AcademicIdentity[],
): MatchDecision {
  const normalized = normalizeQualification(input);
  if (normalized.errors.length > 0 || !normalized.campus) {
    return { status: "INVALID", studentId: null, errors: normalized.errors };
  }

  const scope = identities.filter((identity) => inCampusScope(identity, normalized.campus!));
  if (normalized.registerNumber) {
    const hits = scope.filter(
      (identity) => identity.registerNumber.toLowerCase() === normalized.registerNumber,
    );
    return decide(hits, "register number");
  }
  if (normalized.officialEmail) {
    const hits = scope.filter(
      (identity) => identity.officialEmail.toLowerCase() === normalized.officialEmail,
    );
    return decide(hits, "email");
  }

  const name = token(normalized.name);
  const hits = scope.filter((identity) => token(identity.fullName) === name);
  if (hits.length === 1) return { status: "MATCHED", studentId: hits[0]!.studentId, errors: [] };
  if (hits.length > 1) {
    return { status: "NEEDS_REVIEW", studentId: null, errors: ["More than one student matches."] };
  }
  return { status: "UNMATCHED", studentId: null, errors: [] };
}

function decide(hits: AcademicIdentity[], label: string): MatchDecision {
  if (hits.length === 1) return { status: "MATCHED", studentId: hits[0]!.studentId, errors: [] };
  if (hits.length > 1) {
    return { status: "NEEDS_REVIEW", studentId: null, errors: [`More than one student matches this ${label}.`] };
  }
  return { status: "UNMATCHED", studentId: null, errors: [] };
}

export function reviewPlacementImportRows(rows: PlacementQualificationInput[], identities: AcademicIdentity[]) {
  const working = identities.map((identity) => ({ ...identity }));
  return rows.map((fields, index) => {
    const decision = matchQualification(fields, working);
    if (decision.status === "UNMATCHED") {
      const normalized = normalizeQualification(fields);
      working.push({
        studentId: `pending-${index + 1}`,
        fullName: normalized.name,
        registerNumber: normalized.registerNumber ?? "",
        officialEmail: normalized.officialEmail ?? "",
        campus: normalized.campus,
        recordKind: "placement",
      });
    }
    return { fields, ...decision };
  });
}

export function placementPreviewCounts(summary: {
  matched: number;
  unmatched: number;
  needsReview: number;
  invalid: number;
}) {
  return {
    ready: summary.matched + summary.unmatched,
    needsReview: summary.needsReview,
    invalid: summary.invalid,
  };
}

export function suggestColumnMapping(headers: string[]) {
  const mapping: Partial<Record<PlacementStudentFieldKey, string>> = {};
  const used = new Set<number>();
  for (const field of PLACEMENT_STUDENT_FIELDS) {
    const index = headers.findIndex((header, position) => {
      if (used.has(position)) return false;
      return field.aliases.includes(token(header));
    });
    if (index >= 0) {
      mapping[field.key] = headers[index]!;
      used.add(index);
    }
  }
  return mapping;
}

export function rowFromMapping(
  headers: string[],
  cells: string[],
  mapping: Partial<Record<PlacementStudentFieldKey, string>>,
): PlacementQualificationInput {
  const input = emptyQualificationInput();
  for (const field of PLACEMENT_STUDENT_FIELDS) {
    const header = mapping[field.key];
    if (!header) continue;
    const index = headers.indexOf(header);
    input[field.key] = index >= 0 ? String(cells[index] ?? "") : "";
  }
  return input;
}

export function assertSpreadsheetCells(rows: string[][]) {
  for (const row of rows) {
    for (const cell of row) {
      if (String(cell).trim().startsWith("=")) {
        throw new Error("FORMULA");
      }
    }
  }
}

export function qualificationFilterIsActive(filter: QualificationFilter) {
  return (
    compact(filter.name).length > 0 ||
    filter.campusNotSet ||
    filter.campuses.length > 0 ||
    filter.years.length > 0 ||
    filter.specializations.length > 0 ||
    filter.sections.length > 0 ||
    filter.tenthPercentage != null ||
    filter.twelfthPercentage != null ||
    compact(filter.ugDegree).length > 0 ||
    compact(filter.ugCollege).length > 0 ||
    filter.ugCgpa != null ||
    filter.ugPercentage != null ||
    filter.mbaSemester1 != null ||
    filter.mbaSemester2 != null ||
    filter.mbaSemester3 != null ||
    filter.mbaSemester4 != null
  );
}

function atLeast(value: number | null, minimum: number | null) {
  if (minimum == null) return true;
  return value != null && value >= minimum;
}

export function matchesQualificationFilter(student: ConsolidatedStudent, filter: QualificationFilter) {
  if (!qualificationFilterIsActive(filter)) return true;
  if (compact(filter.name) && !token(student.name).includes(token(filter.name))) return false;
  if (filter.campusNotSet) {
    if (student.campus != null) return false;
  } else if (filter.campuses.length > 0 && (!student.campus || !filter.campuses.includes(student.campus))) {
    return false;
  }
  if (filter.years.length > 0 && (!student.year || !filter.years.includes(student.year))) return false;
  if (
    filter.specializations.length > 0 &&
    (!student.specialization || !filter.specializations.includes(student.specialization))
  ) {
    return false;
  }
  if (filter.sections.length > 0 && (!student.section || !filter.sections.includes(student.section))) return false;
  if (!atLeast(student.tenthPercentage, filter.tenthPercentage)) return false;
  if (!atLeast(student.twelfthPercentage, filter.twelfthPercentage)) return false;
  if (compact(filter.ugDegree) && !token(student.ugDegree ?? "").includes(token(filter.ugDegree))) return false;
  if (compact(filter.ugCollege) && !token(student.ugCollege ?? "").includes(token(filter.ugCollege))) return false;
  if (!atLeast(student.ugCgpa, filter.ugCgpa)) return false;
  if (!atLeast(student.ugPercentage, filter.ugPercentage)) return false;
  if (!atLeast(student.mbaSemester1, filter.mbaSemester1)) return false;
  if (!atLeast(student.mbaSemester2, filter.mbaSemester2)) return false;
  if (!atLeast(student.mbaSemester3, filter.mbaSemester3)) return false;
  if (!atLeast(student.mbaSemester4, filter.mbaSemester4)) return false;
  return true;
}

export function mergeQualification(
  current: ConsolidatedStudent,
  incoming: NormalizedQualification,
): ConsolidatedStudent {
  return {
    studentId: current.studentId,
    name: current.name,
    campus: incoming.campus ?? current.campus,
    year: incoming.year ?? current.year,
    specialization: incoming.specialization ?? current.specialization,
    section: incoming.section ?? current.section,
    tenthPercentage: incoming.tenthPercentage ?? current.tenthPercentage,
    twelfthPercentage: incoming.twelfthPercentage ?? current.twelfthPercentage,
    ugDegree: incoming.ugDegree ?? current.ugDegree,
    ugCollege: incoming.ugCollege ?? current.ugCollege,
    ugCgpa: incoming.ugCgpa ?? current.ugCgpa,
    ugPercentage: incoming.ugPercentage ?? current.ugPercentage,
    mbaSemester1: incoming.mbaSemester1 ?? current.mbaSemester1,
    mbaSemester2: incoming.mbaSemester2 ?? current.mbaSemester2,
    mbaSemester3: incoming.mbaSemester3 ?? current.mbaSemester3,
    mbaSemester4: incoming.mbaSemester4 ?? current.mbaSemester4,
  };
}

export function placementImportStatusLabel(status: PlacementMatchStatus) {
  if (status === "INVALID") return "Invalid";
  if (status === "NEEDS_REVIEW") return "Needs Review";
  return "Ready";
}

export function placementImportDetailLabel(status: PlacementMatchStatus) {
  if (status === "MATCHED") return "Existing Student";
  if (status === "UNMATCHED") return "New Student";
  return null;
}

export function placementImportIsReady(status: PlacementMatchStatus) {
  return status === "MATCHED" || status === "UNMATCHED";
}

export function placementDisplayValue(value: string | number | null | undefined) {
  if (value == null) return "—";
  const text = String(value).trim();
  if (!text || ["null", "undefined", "nan", "n/a"].includes(text.toLowerCase())) return "—";
  return text;
}

export function placementImportResultMessage(imported: number, attention: number) {
  if (imported <= 0 && attention <= 0) return "No students imported";
  if (imported <= 0) return `${attention} need attention`;
  if (attention <= 0) return `${imported} students imported`;
  return `${imported} students imported. ${attention} need attention`;
}

export function placementDatabaseMessage(raw: string, fallback: string) {
  const text = raw.toLowerCase();
  if (text.includes("duplicate key") || text.includes("unique constraint") || text.includes("23505")) {
    return "This student already exists.";
  }
  if (text.includes("invalid input syntax for type uuid") || text.includes("22p02")) {
    return "Unable to save this student.";
  }
  if (text.includes("row-level security") || text.includes("42501")) {
    return "You don't have permission to perform this action.";
  }
  if (text.includes("rpc")) return "Unable to complete the import. Try again.";
  return fallback;
}

export function simulatePlacementImport(rows: PlacementQualificationInput[], identities: AcademicIdentity[]) {
  const working = identities.map((identity) => ({ ...identity }));
  let created = 0;
  let reused = 0;
  let attention = 0;
  const outcomes: Array<{
    action: "reuse" | "create" | "skip";
    status: PlacementMatchStatus;
    studentId: string | null;
  }> = [];
  rows.forEach((fields, index) => {
    const decision = matchQualification(fields, working);
    if (decision.status === "MATCHED" && decision.studentId) {
      reused += 1;
      outcomes.push({ action: "reuse", status: decision.status, studentId: decision.studentId });
      return;
    }
    if (decision.status === "UNMATCHED") {
      const normalized = normalizeQualification(fields);
      const studentId = `new-${index + 1}`;
      working.push({
        studentId,
        fullName: normalized.name,
        registerNumber: normalized.registerNumber ?? "",
        officialEmail: normalized.officialEmail ?? "",
        campus: normalized.campus,
        recordKind: "placement",
      });
      created += 1;
      outcomes.push({ action: "create", status: decision.status, studentId });
      return;
    }
    attention += 1;
    outcomes.push({ action: "skip", status: decision.status, studentId: null });
  });
  return { outcomes, created, reused, attention, identities: working };
}

export function uniqueStudentIds(ids: Array<string | null>) {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}
