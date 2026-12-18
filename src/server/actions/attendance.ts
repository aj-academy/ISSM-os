"use server";



import { revalidatePath } from "next/cache";

import { toSafeClientError } from "@/lib/errors/app-error";

import { logger } from "@/lib/logger/logger";

import {

  cancelAttendanceSessionSchema,

  declareCollegeLeaveSchema,

  markSessionNotConductedSchema,

  openPeriodWiseSessionSchema,

  openTwiceDailySessionSchema,

  requestAttendanceCorrectionSchema,

  reviewAttendanceCorrectionSchema,

  saveAttendanceDraftSchema,

  submitAttendanceSessionSchema,

  zodFieldErrors,

} from "@/lib/validation/attendance";

import {

  approveAttendanceCorrection,

  cancelSubmittedAttendanceSession,

  declareCollegeLeave,

  markPeriodSessionNotConducted,

  openOrCreatePeriodWiseSession,

  openOrCreateTwiceDailySession,

  rejectAttendanceCorrection,

  requestAttendanceCorrection,

  saveAttendanceDraftMarks,

  submitAttendanceSessionComplete,

} from "@/server/services/attendance";



export type AttendanceActionResult =

  | { ok: true; message: string; sessionId?: string; requestId?: string }

  | { ok: false; message: string; fieldErrors?: Record<string, string> };



const FACULTY_PATHS = [
  "/faculty/attendance",
  "/faculty/class-students",
  "/faculty",
  "/academics/faculty/attendance",
  "/academics/faculty/class-students",
  "/academics/faculty",
];

const BROAD_PATHS = [
  ...FACULTY_PATHS,
  "/coordinator/attendance",
  "/coordinator",
  "/academics/coordinator/attendance",
  "/academics/coordinator",
  "/academics/admin/attendance",
  "/student/attendance",
  "/academics/student/attendance",
];

function revalidateAttendance(
  sessionId?: string,
  scope: "faculty" | "broad" = "broad",
) {
  const paths = scope === "faculty" ? FACULTY_PATHS : BROAD_PATHS;
  for (const path of paths) revalidatePath(path);
  if (sessionId) {
    revalidatePath(`/faculty/attendance/session/${sessionId}`);
    revalidatePath(`/academics/faculty/attendance/session/${sessionId}`);
  }
}

async function run(
  label: string,
  work: () => Promise<{ sessionId?: string; requestId?: string } | void>,
  scope: "faculty" | "broad" = "broad",
): Promise<AttendanceActionResult> {
  try {
    const result = await work();
    const sessionId = result && "sessionId" in result ? result.sessionId : undefined;
    const requestId = result && "requestId" in result ? result.requestId : undefined;
    revalidateAttendance(sessionId, scope);
    return { ok: true, message: label, sessionId, requestId };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Attendance action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}



export async function openTwiceDailyAttendanceAction(input: {

  attendanceDate: string;

  dailySlot: "MORNING" | "AFTERNOON";

  facultyAssignmentId?: string;

  classTeacherAssignmentId?: string;

}): Promise<AttendanceActionResult> {

  const parsed = openTwiceDailySessionSchema.safeParse(input);

  if (!parsed.success) {

    return {

      ok: false,

      message: "Invalid attendance session.",

      fieldErrors: zodFieldErrors(parsed.error),

    };

  }

  return run(
    "Attendance session ready.",
    async () => {
      const session = await openOrCreateTwiceDailySession(parsed.data);
      return { sessionId: session.id };
    },
    "faculty",
  );
}

export async function openPeriodWiseAttendanceAction(input: {
  attendanceDate: string;
  timetableEntryId: string;
  facultyAssignmentId: string;
}): Promise<AttendanceActionResult> {
  const parsed = openPeriodWiseSessionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Invalid period attendance session.",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }
  return run(
    "Attendance session ready.",
    async () => {
      const session = await openOrCreatePeriodWiseSession(parsed.data);
      return { sessionId: session.id };
    },
    "faculty",
  );
}

export async function saveAttendanceDraftAction(input: {
  sessionId: string;
  marks: Array<{
    studentProfileId: string;
    studentEnrolmentId: string;
    status: "PRESENT" | "ABSENT" | "OD";
  }>;
}): Promise<AttendanceActionResult> {
  const parsed = saveAttendanceDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Could not save draft.",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }
  return run(
    "Draft attendance saved.",
    async () => {
      await saveAttendanceDraftMarks(parsed.data);
      return { sessionId: parsed.data.sessionId };
    },
    "faculty",
  );
}

export async function submitAttendanceAction(input: {
  sessionId: string;
}): Promise<AttendanceActionResult> {
  const parsed = submitAttendanceSessionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Could not submit attendance.",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }
  return run(
    "Attendance submitted.",
    async () => {
      await submitAttendanceSessionComplete(parsed.data.sessionId);
      return { sessionId: parsed.data.sessionId };
    },
    "broad",
  );
}



export async function requestAttendanceCorrectionAction(input: {

  entryId: string;

  requestedStatus: "PRESENT" | "ABSENT" | "OD";

  reason: string;

  sessionId?: string;

}): Promise<AttendanceActionResult> {

  const parsed = requestAttendanceCorrectionSchema.safeParse(input);

  if (!parsed.success) {

    return {

      ok: false,

      message: "Could not request correction.",

      fieldErrors: zodFieldErrors(parsed.error),

    };

  }

  return run("Correction requested.", async () => {

    const row = await requestAttendanceCorrection(parsed.data);

    return { sessionId: input.sessionId, requestId: row.id };

  });

}



export async function approveAttendanceCorrectionAction(input: {

  requestId: string;

  reviewComment?: string | null;

}): Promise<AttendanceActionResult> {

  const parsed = reviewAttendanceCorrectionSchema.safeParse(input);

  if (!parsed.success) {

    return {

      ok: false,

      message: "Could not approve correction.",

      fieldErrors: zodFieldErrors(parsed.error),

    };

  }

  return run("Correction approved.", async () => {

    const row = await approveAttendanceCorrection(parsed.data);

    return { requestId: row.id };

  });

}



export async function rejectAttendanceCorrectionAction(input: {

  requestId: string;

  reviewComment?: string | null;

}): Promise<AttendanceActionResult> {

  const parsed = reviewAttendanceCorrectionSchema.safeParse(input);

  if (!parsed.success) {

    return {

      ok: false,

      message: "Could not reject correction.",

      fieldErrors: zodFieldErrors(parsed.error),

    };

  }

  return run("Correction rejected.", async () => {

    const row = await rejectAttendanceCorrection(parsed.data);

    return { requestId: row.id };

  });

}



export async function markSessionNotConductedAction(input: {

  sessionId: string;

  conductStatus: "NO_CLASS" | "FACULTY_LEAVE";

  reason?: string | null;

}): Promise<AttendanceActionResult> {

  const parsed = markSessionNotConductedSchema.safeParse(input);

  if (!parsed.success) {

    return {

      ok: false,

      message: "Could not mark class as not conducted.",

      fieldErrors: zodFieldErrors(parsed.error),

    };

  }

  return run(
    "Class marked as not conducted.",
    async () => {
      const row = await markPeriodSessionNotConducted(parsed.data);
      return { sessionId: row.id };
    },
    "faculty",
  );
}



export async function cancelAttendanceSessionAction(input: {

  sessionId: string;

  reason: string;

}): Promise<AttendanceActionResult> {

  const parsed = cancelAttendanceSessionSchema.safeParse(input);

  if (!parsed.success) {

    return {

      ok: false,

      message: "Could not cancel attendance session.",

      fieldErrors: zodFieldErrors(parsed.error),

    };

  }

  return run("Attendance session cancelled.", async () => {

    const row = await cancelSubmittedAttendanceSession(parsed.data);

    return { sessionId: row.id };

  });

}



export async function declareCollegeLeaveAction(input: {

  attendanceDate: string;

  programmeId: string;

  batchId: string;

  semesterId: string;

  sectionId: string;

  reason: string;

}): Promise<AttendanceActionResult> {

  const parsed = declareCollegeLeaveSchema.safeParse(input);

  if (!parsed.success) {

    return {

      ok: false,

      message: "Could not declare College Leave.",

      fieldErrors: zodFieldErrors(parsed.error),

    };

  }

  return run("College Leave declared.", async () => {

    await declareCollegeLeave(parsed.data);

  });

}


