import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  batchesForSchedulingYear,
  hasCompleteClassContext,
  parseAcademicSchedulingContext,
  parseAcademicSchedulingStep,
  resolveSchedulingStep,
  SCHEDULING_READ_PAGE_CAP,
  shouldContinueBoundedRead,
  type AcademicSchedulingContext,
  type AcademicSchedulingStep,
} from "@/lib/academic-scheduling";
import { parseMappingQuery } from "@/lib/mapping-query";
import { MAX_PAGE_SIZE } from "@/lib/pagination";
import type { TeachingAssignmentRow } from "@/lib/teaching-assignments";
import { DEFAULT_INSTITUTION_TIMEZONE, todayCivilDate } from "@/lib/timetable/day-of-week";
import { parseTimetableContext, parseTimetableQuery, parseWeekStart } from "@/lib/timetable-query";
import { isAcademicAdminSession } from "@/server/authz/academic-access";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { requireActiveUser } from "@/server/authz/require-user";
import { listCampusAcademicsFaculty } from "@/server/services/academic-mapping/campus-setup";
import { listTeachingAssignments } from "@/server/services/academic-mapping/assignments";
import {
  listAcademicSelectOptions,
  listSubjectsForSchedulingClass,
} from "@/server/services/academic-mapping/options";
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
  const [options, deskAuth] = await Promise.all([
    listAcademicSelectOptions(),
    resolveSoftDeskAuthStamp(session, {
      role: canManageClassTeacher ? "MODULE_ADMIN" : "FACULTY_COORDINATOR",
    }),
  ]);
  const civilToday = todayCivilDate(DEFAULT_INSTITUTION_TIMEZONE);
  const weekStart = parseWeekStart(searchParams, civilToday) ?? parseWeekStart({}, civilToday)!;

  let loadError: string | undefined;
  let assignmentItems: TeachingAssignmentRow[] = [];
  let assignmentTotal = 0;
  let campusFaculty: Awaited<ReturnType<typeof listCampusAcademicsFaculty>> = [];
  let timetableItems: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let assignments: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["assignments"] = [];
  let masters: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["masters"] | null = null;
  let week: Awaited<ReturnType<typeof resolveManagerWeek>>["occurrences"] = [];
  let readLimitNotice: string | undefined;
  let classSubjects: Awaited<ReturnType<typeof listSubjectsForSchedulingClass>>["subjects"] = [];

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
      const subjectInput: Record<string, string | undefined> = {
        ...mappingInput,
        assignmentType: "SUBJECT",
      };
      delete subjectInput.academicYearId;
      const [subjectRows, classTeacherRows, timetableOptions, campusFacultyRows, subjectList] =
        await Promise.all([
          collectAssignmentPages(subjectInput),
          collectAssignmentPages({
            status: "ACTIVE",
            assignmentType: "CLASS_TEACHER",
            sectionId: context.sectionId,
          }),
          listTimetableAssignmentOptions({ sectionId: context.sectionId }),
          canManageClassTeacher ? listCampusAcademicsFaculty() : Promise.resolve([]),
          listSubjectsForSchedulingClass(context.programmeId, context.semesterId),
        ]);
      classSubjects = subjectList.subjects;

      assignmentItems = [...subjectRows.items, ...classTeacherRows.items];
      assignmentTotal = subjectRows.total + classTeacherRows.total;
      campusFaculty = campusFacultyRows;
      assignments = timetableOptions.assignments;
      masters = timetableOptions.masters;

      const timetableQuery = parseTimetableQuery(searchParams);
      const [listEntries, weekRows] = await Promise.all([
        collectTimetablePages({
          ...timetableQuery,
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
      week = weekRows.occurrences;
      const notices = [
        subjectRows.truncated || subjectList.truncated
          ? "Subject allocation reached the 500-row read limit for this class."
          : "",
        listEntries.truncated || timetableOptions.truncated
          ? "Timetable records reached the 500-row read limit for this class."
          : "",
        weekRows.truncated ? "This week view reached its read limit for this class." : "",
      ].filter(Boolean);
      readLimitNotice = notices.length > 0 ? notices.join(" ") : undefined;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Academic scheduling could not be loaded.";
    }
  }

  return {
    session,
    deskAuthKey: deskAuth.authKey,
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
    classSubjects,
    readLimitNotice,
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
  const cohorts = batchesForSchedulingYear(
    options.batches,
    context.programmeId,
    context.academicYearId,
  );
  return {
    programme: find(options.programmes, context.programmeId),
    academicYear: find(options.academicYears, context.academicYearId),
    batch: cohorts.length === 1 ? "" : find(options.batches, context.batchId),
    semester: find(options.semesters, context.semesterId),
    section: find(options.sections, context.sectionId),
  };
}

async function collectAssignmentPages(input: Record<string, string | undefined>) {
  const items: TeachingAssignmentRow[] = [];
  let total = 0;
  let truncated = false;
  for (let page = 1; page <= SCHEDULING_READ_PAGE_CAP; page += 1) {
    const result = await listTeachingAssignments(
      parseMappingQuery({ ...input, page: String(page), pageSize: String(MAX_PAGE_SIZE) }),
    );
    total = result.total;
    items.push(...result.items);
    const decision = shouldContinueBoundedRead({
      page,
      pageCap: SCHEDULING_READ_PAGE_CAP,
      pageCount: result.items.length,
      pageSize: MAX_PAGE_SIZE,
      loaded: items.length,
      total,
    });
    truncated = decision.truncated;
    if (!decision.continue) break;
  }
  return { items, total, truncated };
}

async function collectTimetablePages(
  query: Parameters<typeof listTimetableEntries>[0],
) {
  const items: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let total = 0;
  let truncated = false;
  for (let page = 1; page <= SCHEDULING_READ_PAGE_CAP; page += 1) {
    const result = await listTimetableEntries({ ...query, page, pageSize: MAX_PAGE_SIZE });
    total = result.total;
    items.push(...result.items);
    const decision = shouldContinueBoundedRead({
      page,
      pageCap: SCHEDULING_READ_PAGE_CAP,
      pageCount: result.items.length,
      pageSize: MAX_PAGE_SIZE,
      loaded: items.length,
      total,
    });
    truncated = decision.truncated;
    if (!decision.continue) break;
  }
  return { items, total, truncated };
}

export type LoadedSchedulingWorkspace = Awaited<
  ReturnType<typeof loadAcademicSchedulingWorkspace>
>;

export type { AcademicSchedulingStep, AcademicSchedulingContext };
