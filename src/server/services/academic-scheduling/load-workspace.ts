import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  hasCompleteClassContext,
  parseAcademicSchedulingContext,
  parseAcademicSchedulingStep,
  resolveSchedulingStep,
  type AcademicSchedulingContext,
  type AcademicSchedulingStep,
} from "@/lib/academic-scheduling";
import { parseMappingQuery } from "@/lib/mapping-query";
import { MAX_PAGE_SIZE } from "@/lib/pagination";
import type { TeachingAssignmentRow } from "@/lib/teaching-assignments";
import { parseTimetableContext, parseTimetableQuery, parseWeekStart } from "@/lib/timetable-query";
import { isAcademicAdminSession } from "@/server/authz/academic-access";
import { requireActiveUser } from "@/server/authz/require-user";
import { listCampusAcademicsFaculty } from "@/server/services/academic-mapping/campus-setup";
import { listTeachingAssignments } from "@/server/services/academic-mapping/assignments";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { listTimetableEntries } from "@/server/services/timetable/entries";
import { listTimetableAssignmentOptions } from "@/server/services/timetable/options";
import { resolveManagerWeek } from "@/server/services/timetable/resolve";

export async function loadAcademicSchedulingWorkspace(
  searchParams: Record<string, string | string[] | undefined>,
) {
  const session = await requireActiveUser();
  const configured = isPublicSupabaseConfigured();
  const requestedStep = parseAcademicSchedulingStep(searchParams);
  const context = parseAcademicSchedulingContext(searchParams);
  const step = resolveSchedulingStep(requestedStep, context);
  const canManageClassTeacher = isAcademicAdminSession(session);
  const options = await listAcademicSelectOptions();
  const weekStart =
    parseWeekStart(searchParams, new Date().toISOString().slice(0, 10)) ??
    new Date().toISOString().slice(0, 10);

  let loadError: string | undefined;
  let assignmentItems: TeachingAssignmentRow[] = [];
  let assignmentTotal = 0;
  let campusFaculty: Awaited<ReturnType<typeof listCampusAcademicsFaculty>> = [];
  let timetableItems: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let assignments: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["assignments"] = [];
  let masters: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["masters"] | null = null;
  let week: Awaited<ReturnType<typeof resolveManagerWeek>> = [];

  const mappingInput: Record<string, string | undefined> = {
    page: "1",
    pageSize: String(MAX_PAGE_SIZE),
    status: "ACTIVE",
    assignmentType: "ALL",
  };
  if (context.programmeId) mappingInput.programmeId = context.programmeId;
  if (context.academicYearId) mappingInput.academicYearId = context.academicYearId;
  if (context.batchId) mappingInput.batchId = context.batchId;
  if (context.semesterId) mappingInput.semesterId = context.semesterId;
  if (context.sectionId) mappingInput.sectionId = context.sectionId;
  const mappingQuery = parseMappingQuery(mappingInput);
  const timetableView = parseTimetableContext(searchParams).view;
  const contextReady = hasCompleteClassContext(context);

  if (configured && contextReady) {
    try {
      const [list, timetableOptions, campusFacultyRows] = await Promise.all([
        listTeachingAssignments(mappingQuery),
        listTimetableAssignmentOptions(),
        canManageClassTeacher ? listCampusAcademicsFaculty() : Promise.resolve([]),
      ]);

      assignmentItems = list.items;
      assignmentTotal = list.total;
      campusFaculty = campusFacultyRows;
      assignments = timetableOptions.assignments;
      masters = timetableOptions.masters;

      const timetableQuery = parseTimetableQuery(searchParams);
      const [listEntries, weekRows] = await Promise.all([
        listTimetableEntries({
          ...timetableQuery,
          page: 1,
          pageSize: MAX_PAGE_SIZE,
          status: "ALL",
          scheduleType: "ALL",
          sectionId: context.sectionId || undefined,
          programmeId: context.programmeId || undefined,
        }),
        resolveManagerWeek(weekStart, {
          sectionId: context.sectionId || undefined,
        }),
      ]);
      timetableItems = listEntries.items;
      week = weekRows;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Academic scheduling could not be loaded.";
    }
  }

  return {
    session,
    configured,
    step,
    context,
    canManageClassTeacher,
    options,
    mappingQuery,
    assignmentItems,
    assignmentTotal,
    campusFaculty,
    timetableItems,
    assignments,
    masters,
    week,
    weekStart,
    timetableView,
    loadError,
    labels: resolveContextLabels(context, options),
  };
}

function resolveContextLabels(
  context: AcademicSchedulingContext,
  options: Awaited<ReturnType<typeof listAcademicSelectOptions>>,
) {
  const find = (rows: Array<{ id: string; label: string }>, id: string) =>
    rows.find((row) => row.id === id)?.label ?? "";
  return {
    programme: find(options.programmes, context.programmeId),
    academicYear: find(options.academicYears, context.academicYearId),
    batch: find(options.batches, context.batchId),
    semester: find(options.semesters, context.semesterId),
    section: find(options.sections, context.sectionId),
  };
}

export type LoadedSchedulingWorkspace = Awaited<
  ReturnType<typeof loadAcademicSchedulingWorkspace>
>;

export type { AcademicSchedulingStep, AcademicSchedulingContext };
