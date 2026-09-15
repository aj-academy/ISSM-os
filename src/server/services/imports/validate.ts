import { facultyInputSchema, studentInputSchema } from "@/lib/validation/people";
import type { PendingAcademicMapping } from "@/types/people";

export type MasterLookup = {
  programmes: Map<string, { id: string; name: string }>;
  academicYears: Map<string, { id: string }>;
  batches: Map<string, { id: string; programmeId: string }>;
  semesters: Map<string, { id: string; programmeId: string }>;
  sections: Map<string, { id: string; batchId: string; semesterId: string }>;
  specializations: Map<string, { id: string; programmeId: string }>;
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
  const email = parsed.success ? parsed.data.officialEmail : "";
  if (register && seenRegisters.has(register)) {
    errors.push("Duplicate register number in this file.");
  }
  if (email && seenEmails.has(email)) {
    errors.push("Duplicate official email in this file.");
  }
  if (register) seenRegisters.add(register);
  if (email) seenEmails.add(email);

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
    batchName: pick(row, ["batch", "batch_name"]),
    academicYearCode: pick(row, ["academic_year", "academic_year_code", "year"]),
    semesterName: pick(row, ["semester", "semester_name"]),
    sectionName: pick(row, ["section", "section_name"]),
    specializationName: pick(row, ["specialization", "specialisation"]),
  };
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

  if (academic.batchName) {
    if (!programme) {
      errors.push("Batch requires a valid programme.");
    } else {
      const batch = lookup.batches.get(`${programme.id}:${key(academic.batchName)}`);
      if (!batch) errors.push("Unknown batch for the selected programme.");
      else pending.batchId = batch.id;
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
        errors.push("Section is not compatible with the selected batch and semester.");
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

  return { errors, pending };
}
