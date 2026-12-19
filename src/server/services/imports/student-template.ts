import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { STUDENT_IMPORT_HEADERS } from "@/lib/imports/student-template-headers";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import {
  excludeHiddenIds,
  loadCampusHiddenAcademicSetupIds,
} from "@/server/services/academic-masters/campus-visibility";

export { STUDENT_IMPORT_HEADERS };

type DynamicTemplateSetup = {
  campusCodes: string[];
  academicYears: string[];
  programmes: Array<{ code: string; name: string }>;
  batches: Array<{ name: string; programmeCode: string; academicYearCode: string }>;
  semesters: Array<{ name: string; programmeCode: string }>;
  sections: Array<{ name: string; batchName: string; semesterName: string; campusCode: string }>;
  specializations: Array<{ name: string; programmeCode: string }>;
};

async function loadDynamicTemplateSetup(): Promise<DynamicTemplateSetup> {
  if (!isPublicSupabaseConfigured()) {
    return {
      campusCodes: [],
      academicYears: [],
      programmes: [],
      batches: [],
      semesters: [],
      sections: [],
      specializations: [],
    };
  }
  const session = await requireAcademicAdmin();
  const institutionId = session.user.institution_id;
  let actorCampusId: string | null = null;
  try {
    actorCampusId = await resolveActorCampusIdForSession(session);
  } catch {
    actorCampusId = null;
  }

  const supabase = await createAuthenticatedServerClient();
  let sectionsQuery = supabase
    .from("sections")
    .select("id, name, batch_id, semester_id, campus_id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .is("deleted_at", null)
    .order("name");
  if (actorCampusId) {
    sectionsQuery = sectionsQuery.eq("campus_id", actorCampusId);
  }

  let campusesQuery = supabase
    .from("campuses")
    .select("id, code, name")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .order("display_order");
  if (actorCampusId) {
    campusesQuery = campusesQuery.eq("id", actorCampusId);
  }

  const [campusesRes, yearsRes, progsRes, batchesRes, semsRes, secsRes, specsRes] =
    await Promise.all([
      campusesQuery,
      supabase
        .from("academic_years")
        .select("id, code")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null)
        .order("code", { ascending: false }),
      supabase
        .from("programmes")
        .select("id, code, name")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null)
        .order("code"),
      supabase
        .from("batches")
        .select("id, name, programme_id, academic_year_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null)
        .order("name"),
      supabase
        .from("semesters")
        .select("id, name, programme_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null)
        .order("name"),
      sectionsQuery,
      supabase
        .from("specializations")
        .select("id, name, programme_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null)
        .order("name"),
    ]);

  const hidden = await loadCampusHiddenAcademicSetupIds(actorCampusId);
  const visibleYears = excludeHiddenIds(
    (yearsRes.data ?? []).map((y) => ({ ...y, id: String(y.id) })),
    hidden.ACADEMIC_YEAR,
  );
  const visibleProgrammes = excludeHiddenIds(
    (progsRes.data ?? []).map((p) => ({ ...p, id: String(p.id) })),
    hidden.PROGRAMME,
  );
  const visibleProgrammeIds = new Set(visibleProgrammes.map((p) => p.id));
  const visibleBatches = (batchesRes.data ?? []).filter((b) =>
    visibleProgrammeIds.has(String(b.programme_id)),
  );
  const visibleSemesters = excludeHiddenIds(
    (semsRes.data ?? []).map((s) => ({ ...s, id: String(s.id) })),
    hidden.SEMESTER,
  ).filter((s) => visibleProgrammeIds.has(String(s.programme_id)));
  const visibleSpecializations = excludeHiddenIds(
    (specsRes.data ?? []).map((sp) => ({ ...sp, id: String(sp.id) })),
    hidden.SPECIALIZATION,
  ).filter((sp) => visibleProgrammeIds.has(String(sp.programme_id)));

  const campusById = new Map<string, string>(
    (campusesRes.data ?? []).map((c) => [String(c.id), String(c.code)]),
  );
  const yearById = new Map<string, string>(
    visibleYears.map((y) => [String(y.id), String(y.code)]),
  );
  const progById = new Map<string, string>(
    visibleProgrammes.map((p) => [String(p.id), String(p.code)]),
  );
  const batchById = new Map<string, string>(
    visibleBatches.map((b) => [String(b.id), String(b.name)]),
  );
  const semById = new Map<string, string>(
    visibleSemesters.map((s) => [String(s.id), String(s.name)]),
  );

  return {
    campusCodes: (campusesRes.data ?? []).map((c) => String(c.code)),
    academicYears: visibleYears.map((y) => String(y.code)),
    programmes: visibleProgrammes.map((p) => ({
      code: String(p.code),
      name: String(p.name),
    })),
    batches: visibleBatches.map((b) => ({
      name: String(b.name),
      programmeCode: progById.get(String(b.programme_id)) ?? "",
      academicYearCode: yearById.get(String(b.academic_year_id)) ?? "",
    })),
    semesters: visibleSemesters.map((s) => ({
      name: String(s.name),
      programmeCode: progById.get(String(s.programme_id)) ?? "",
    })),
    sections: (secsRes.data ?? []).map((s) => ({
      name: String(s.name),
      batchName: batchById.get(String(s.batch_id)) ?? "",
      semesterName: semById.get(String(s.semester_id)) ?? "",
      campusCode: campusById.get(String(s.campus_id)) ?? "",
    })),
    specializations: visibleSpecializations.map((sp) => ({
      name: String(sp.name),
      programmeCode: progById.get(String(sp.programme_id)) ?? "",
    })),
  };
}

export async function getStudentImportTemplateCsv(): Promise<string> {
  const setup = await loadDynamicTemplateSetup();
  const header = STUDENT_IMPORT_HEADERS.join(",");
  const sampleSection = setup.sections[0];
  const sampleBatch =
    (sampleSection && setup.batches.find((b) => b.name === sampleSection.batchName)) ||
    setup.batches[0];
  const campusCode = sampleSection?.campusCode || setup.campusCodes[0] || "";
  const academicYear = sampleBatch?.academicYearCode || setup.academicYears[0] || "";
  const programmeCode = sampleBatch?.programmeCode || setup.programmes[0]?.code || "";
  const batchCode = sampleBatch?.name || "";
  const semesterName = sampleSection?.semesterName || setup.semesters[0]?.name || "";
  const sectionName = sampleSection?.name || "";
  const example = [
    "REG-2026-001",
    "Sample Student Name",
    "sample.student@college.edu",
    "9876543210",
    "ACTIVE",
    campusCode,
    academicYear,
    programmeCode,
    batchCode,
    semesterName,
    sectionName,
    "",
  ].join(",");
  return `${header}\n${example}\n`;
}

export async function getStudentImportTemplateXlsx(): Promise<Uint8Array> {
  const setup = await loadDynamicTemplateSetup();
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ISSM College OS";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Student Import");
  sheet.columns = [
    { header: "register_number", key: "register_number", width: 20 },
    { header: "full_name", key: "full_name", width: 26 },
    { header: "official_email", key: "official_email", width: 30 },
    { header: "mobile", key: "mobile", width: 16 },
    { header: "status", key: "status", width: 12 },
    { header: "campus_code", key: "campus_code", width: 16 },
    { header: "academic_year", key: "academic_year", width: 16 },
    { header: "programme_code", key: "programme_code", width: 18 },
    { header: "batch_code", key: "batch_code", width: 20 },
    { header: "semester_name", key: "semester_name", width: 18 },
    { header: "section_name", key: "section_name", width: 14 },
    { header: "specialization_code", key: "specialization_code", width: 22 },
  ];

  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];

  // Reference sheet populated dynamically from live authorized academic setup
  const refSheet = workbook.addWorksheet("Academic Setup Reference");
  const uniqueCampuses = [...new Set(setup.campusCodes.filter(Boolean))];
  const uniqueYears = [...new Set(setup.academicYears.filter(Boolean))];
  const uniqueProgrammes = [...new Set(setup.programmes.map((p) => p.code).filter(Boolean))];
  const uniqueBatches = [...new Set(setup.batches.map((b) => b.name).filter(Boolean))];
  const uniqueSemesters = [...new Set(setup.semesters.map((s) => s.name).filter(Boolean))];
  const uniqueSections = [...new Set(setup.sections.map((s) => s.name).filter(Boolean))];
  const uniqueSpecs = [...new Set(setup.specializations.map((s) => s.name).filter(Boolean))];

  refSheet.addRow([
    "Campuses",
    "Academic Years",
    "Programmes",
    "Batches",
    "Semesters",
    "Sections",
    "Specializations",
  ]);
  refSheet.getRow(1).font = { bold: true };

  const maxLen = Math.max(
    1,
    uniqueCampuses.length,
    uniqueYears.length,
    uniqueProgrammes.length,
    uniqueBatches.length,
    uniqueSemesters.length,
    uniqueSections.length,
    uniqueSpecs.length,
  );
  for (let i = 0; i < maxLen; i += 1) {
    refSheet.addRow([
      uniqueCampuses[i] ?? "",
      uniqueYears[i] ?? "",
      uniqueProgrammes[i] ?? "",
      uniqueBatches[i] ?? "",
      uniqueSemesters[i] ?? "",
      uniqueSections[i] ?? "",
      uniqueSpecs[i] ?? "",
    ]);
  }
  refSheet.columns.forEach((col) => {
    col.width = 22;
  });

  // Apply dropdown data validation for rows 2..500 referencing live Academic Setup
  const VALIDATION_END_ROW = 500;
  for (let rowIdx = 2; rowIdx <= VALIDATION_END_ROW; rowIdx += 1) {
    sheet.getCell(`E${rowIdx}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"ACTIVE,INACTIVE"'],
    };
    if (uniqueCampuses.length > 0) {
      sheet.getCell(`F${rowIdx}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'Academic Setup Reference'!$A$2:$A$${uniqueCampuses.length + 1}`],
      };
    }
    if (uniqueYears.length > 0) {
      sheet.getCell(`G${rowIdx}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'Academic Setup Reference'!$B$2:$B$${uniqueYears.length + 1}`],
      };
    }
    if (uniqueProgrammes.length > 0) {
      sheet.getCell(`H${rowIdx}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'Academic Setup Reference'!$C$2:$C$${uniqueProgrammes.length + 1}`],
      };
    }
    if (uniqueBatches.length > 0) {
      sheet.getCell(`I${rowIdx}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'Academic Setup Reference'!$D$2:$D$${uniqueBatches.length + 1}`],
      };
    }
    if (uniqueSemesters.length > 0) {
      sheet.getCell(`J${rowIdx}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'Academic Setup Reference'!$E$2:$E$${uniqueSemesters.length + 1}`],
      };
    }
    if (uniqueSections.length > 0) {
      sheet.getCell(`K${rowIdx}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'Academic Setup Reference'!$F$2:$F$${uniqueSections.length + 1}`],
      };
    }
    if (uniqueSpecs.length > 0) {
      sheet.getCell(`L${rowIdx}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'Academic Setup Reference'!$G$2:$G$${uniqueSpecs.length + 1}`],
      };
    }
  }

  const instructions = workbook.addWorksheet("Instructions");
  instructions.addRows([
    ["ISSM Student Bulk Import — Instructions"],
    [],
    ["Prerequisite"],
    ["Configure Academic Year, Programme, Batch, Semester, Section and Campus in Academic Setup before importing."],
    [],
    ["Required identity fields"],
    ["register_number", "Unique student register number"],
    ["full_name", "Student full name"],
    ["official_email", "Unique official student email"],
    [],
    ["Optional identity fields"],
    ["mobile", "10-digit Indian mobile number"],
    ["status", "ACTIVE or INACTIVE (default ACTIVE)"],
    [],
    ["Dynamic academic setup columns (see Academic Setup Reference sheet)"],
    ["campus_code", "Authorized campus code (defaults to your currently selected campus)"],
    ["academic_year", "Active academic year code from Academic Setup"],
    ["programme_code", "Active programme code from Academic Setup"],
    ["batch_code", "Active batch name belonging to the selected programme and academic year"],
    ["semester_name", "Active semester name belonging to the selected programme"],
    ["section_name", "Active section name belonging to the selected batch, semester and campus"],
    ["specialization_code", "Optional active specialization belonging to the selected programme"],
    [],
    ["Important rules"],
    ["- Students are NOT automatically invited during import. Use Send Invitations from the Students page after review."],
    ["- Duplicate register numbers or emails (in file or already registered) are flagged before import."],
    ["- Invalid rows are never imported silently."],
  ]);
  instructions.getColumn(1).width = 28;
  instructions.getColumn(2).width = 76;

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
