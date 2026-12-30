import { facultyInputSchema, studentInputSchema } from "@/lib/validation/people";
import type { PendingAcademicMapping } from "@/types/people";

export type MasterLookup = {
  programmes: Map<string, { id: string; name: string }>;
  academicYears: Map<string, { id: string }>;
  batches: Map<string, { id: string; programmeId: string; academicYearId?: string }>;
  semesters: Map<string, { id: string; programmeId: string }>;
  sections: Map<string, { id: string; batchId: string; semesterId: string; campusId?: string }>;
  specializations: Map<string, { id: string; programmeId: string }>;
  campuses?: Map<string, { id: string; code: string; name: string }>;
  actorCampusId?: string | null;
  existingRegisters?: Set<string>;
  existingEmails?: Set<string>;
};

export type ValidatedImportRow = {
  status: "VALID" | "INVALID";
  errors: string[];
  identity: Record<string, string | null>;
  pendingAcademicMapping: PendingAcademicMapping | null;
};

function pick(row: Record<string, string>, keys: string[]) {
  for (const key of keys) {
    if (row[key]) return row[key];
  }
  return "";
}

function key(value: string) {
  return value.trim().toLowerCase();
}

export function validateStudentImportRow(
  row: Record<string, string>,
  lookup: MasterLookup,
  seenRegisters: Set<string>,
  seenEmails: Set<string>,
): ValidatedImportRow {
  const errors: string[] = [];
  const parsed = studentInputSchema.safeParse({
    registerNumber: pick(row, ["register_number", "register", "roll_number", "roll"]),
    fullName: pick(row, ["student_name", "full_name", "name"]),
    officialEmail: pick(row, ["official_email", "email"]),
    mobile: pick(row, ["mobile", "phone"]),
    status: pick(row, ["status"]) || "ACTIVE",
  });

  if (!parsed.success) {
    errors.push(...parsed.error.issues.map((issue) => issue.message));
  }

  const register = parsed.success ? parsed.data.registerNumber.toLowerCase() : "";
  const email = parsed.success ? parsed.data.officialEmail.toLowerCase() : "";
  if (register && seenRegisters.has(register)) {
    errors.push("Duplicate register number in this file.");
  }
  if (email && seenEmails.has(email)) {
    errors.push("Duplicate official email in this file.");
  }
  if (register && lookup.existingRegisters?.has(register)) {
    errors.push("Register number already exists in the institution.");
  }
  if (email && lookup.existingEmails?.has(email)) {
    errors.push("Official email already exists in the institution.");
  }
  if (register) seenRegisters.add(register);
  if (email) seenEmails.add(email);

  const campusValue = pick(row, ["campus_code", "campus", "campus_name"]);
  if (campusValue && lookup.campuses && lookup.campuses.size > 0) {
    const matchedCampus = lookup.campuses.get(key(campusValue));
    if (!matchedCampus) {
      errors.push("Campus is not recognized or not authorized for your account.");
    } else if (lookup.actorCampusId && matchedCampus.id !== lookup.actorCampusId) {
      errors.push("Campus does not match your currently selected campus.");
    }
  }

  const academic = extractAcademicFields(row);
  let pending: PendingAcademicMapping | null = null;
  if (hasAnyAcademicField(academic)) {
    const mapped = validateAcademicMapping(academic, lookup);
    errors.push(...mapped.errors);
    pending = mapped.pending;
  }

  return {
    status: errors.length === 0 ? "VALID" : "INVALID",
    errors,
    identity: parsed.success
      ? {
          registerNumber: parsed.data.registerNumber,
          fullName: parsed.data.fullName,
          officialEmail: parsed.data.officialEmail,
          mobile: parsed.data.mobile,
          status: parsed.data.status,
        }
      : {},
    pendingAcademicMapping: pending,
  };
}

export function validateFacultyImportRow(
  row: Record<string, string>,
  seenEmployees: Set<string>,
  seenEmails: Set<string>,
): ValidatedImportRow {
  const errors: string[] = [];
  const parsed = facultyInputSchema.safeParse({
    employeeId: pick(row, ["employee_id", "employee", "staff_id"]),
    fullName: pick(row, ["faculty_name", "full_name", "name"]),
    officialEmail: pick(row, ["official_email", "email"]),
    phone: pick(row, ["phone", "mobile"]),
    department: pick(row, ["department"]),
    designation: pick(row, ["designation"]),
    status: pick(row, ["status"]) || "ACTIVE",
  });

  if (!parsed.success) {
    errors.push(...parsed.error.issues.map((issue) => issue.message));
  }

  const employee = parsed.success ? parsed.data.employeeId.toLowerCase() : "";
  const email = parsed.success ? parsed.data.officialEmail : "";
  if (employee && seenEmployees.has(employee)) {
    errors.push("Duplicate employee ID in this file.");
  }
  if (email && seenEmails.has(email)) {
    errors.push("Duplicate official email in this file.");
  }
  if (employee) seenEmployees.add(employee);
  if (email) seenEmails.add(email);

  return {
    status: errors.length === 0 ? "VALID" : "INVALID",
    errors,
    identity: parsed.success
      ? {
          employeeId: parsed.data.employeeId,
          fullName: parsed.data.fullName,
          officialEmail: parsed.data.officialEmail,
          phone: parsed.data.phone,
          department: parsed.data.department,
          designation: parsed.data.designation,
          status: parsed.data.status,
        }
      : {},
    pendingAcademicMapping: null,
  };
}

function extractAcademicFields(row: Record<string, string>) {
  return {
    programmeCode: pick(row, ["programme", "programme_code", "program"]),
    batchName: pick(row, ["batch", "batch_name", "batch_code"]),
    academicYearCode: pick(row, ["academic_year", "academic_year_code", "year"]),
    semesterName: pick(row, ["semester", "semester_name"]),
    sectionName: pick(row, ["section", "section_name"]),
    specializationName: pick(row, ["specialization", "specialisation", "specialization_code"]),
  };
}

/** True when the row asks for a class placement, so Academic Setup must be available. */
export function rowHasAcademicFields(row: Record<string, string>) {
  return hasAnyAcademicField(extractAcademicFields(row));
}

function hasAnyAcademicField(value: Record<string, string>) {
  return Object.values(value).some((item) => item.length > 0);
}

function validateAcademicMapping(
  academic: ReturnType<typeof extractAcademicFields>,
  lookup: MasterLookup,
) {
  const errors: string[] = [];
  const pending: PendingAcademicMapping = { ...academic };

  const programme = academic.programmeCode
    ? lookup.programmes.get(key(academic.programmeCode))
    : undefined;
  if (academic.programmeCode && !programme) {
    errors.push("Unknown programme.");
  }
  if (programme) pending.programmeId = programme.id;

  if (academic.academicYearCode) {
    const year = lookup.academicYears.get(key(academic.academicYearCode));
    if (!year) errors.push("Unknown academic year.");
    else pending.academicYearId = year.id;
  }

  let matchedBatch: { id: string; programmeId: string; academicYearId?: string } | undefined;
  if (academic.batchName) {
    if (!programme) {
      errors.push("Batch requires a valid programme.");
    } else {
      matchedBatch = lookup.batches.get(`${programme.id}:${key(academic.batchName)}`);
      if (!matchedBatch) errors.push("Unknown batch for the selected programme.");
      else {
        pending.batchId = matchedBatch.id;
        if (
          pending.academicYearId &&
          matchedBatch.academicYearId &&
          matchedBatch.academicYearId !== pending.academicYearId
        ) {
          errors.push("Batch does not belong to the selected academic year.");
        } else if (!pending.academicYearId && matchedBatch.academicYearId) {
          pending.academicYearId = matchedBatch.academicYearId;
        }
      }
    }
  }

  if (academic.semesterName) {
    if (!programme) {
      errors.push("Semester requires a valid programme.");
    } else {
      const semester = lookup.semesters.get(`${programme.id}:${key(academic.semesterName)}`);
      if (!semester) errors.push("Unknown semester for the selected programme.");
      else pending.semesterId = semester.id;
    }
  }

  if (academic.sectionName) {
    if (!pending.batchId || !pending.semesterId) {
      errors.push("Section requires a valid batch and semester.");
    } else {
      const section = lookup.sections.get(
        `${pending.batchId}:${pending.semesterId}:${key(academic.sectionName)}`,
      );
      if (!section) {
        errors.push("Section is not compatible with the selected batch, semester, and campus.");
      } else {
        pending.sectionId = section.id;
      }
    }
  }

  if (academic.specializationName) {
    if (!programme) {
      errors.push("Specialization requires a valid programme.");
    } else {
      const specialization = lookup.specializations.get(
        `${programme.id}:${key(academic.specializationName)}`,
      );
      if (!specialization) errors.push("Unknown specialization for the selected programme.");
      else pending.specializationId = specialization.id;
    }
  }

  // Prevent partial academic mappings from passing preview and being silently skipped at confirm time.
  if (errors.length === 0) {
    const missing: string[] = [];
    if (!pending.programmeId) missing.push("programme");
    if (!pending.batchId) missing.push("batch");
    if (!pending.semesterId) missing.push("semester");
    if (!pending.sectionId) missing.push("section");
    if (missing.length > 0) {
      errors.push(
        `Incomplete academic mapping: provide ${missing.join(", ")} (or leave all academic mapping columns blank).`,
      );
    }
  }

  return { errors, pending };
}
