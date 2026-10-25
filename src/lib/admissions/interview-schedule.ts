import { AppError } from "@/lib/errors/app-error";
import {
  civilDateTimeToUtcIso,
  isNaiveCivilDateTime,
} from "@/lib/placement/institution-datetime";
import { isSafeHttpsMeetingUrl } from "@/lib/admissions/meeting-url";

export function resolveInterviewScheduleInstant(civilDateTime: string, timeZone: string | null) {
  const civil = civilDateTime.trim();
  if (!isNaiveCivilDateTime(civil)) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid schedule date and time.", {
      fieldErrors: { scheduledAt: "Choose a date and time in the institution timezone." },
    });
  }
  const zone = timeZone?.trim() ?? "";
  if (!zone) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Institution timezone must be configured before scheduling an interview.",
      { fieldErrors: { scheduledAt: "Institution timezone is not configured." } },
    );
  }
  try {
    return civilDateTimeToUtcIso(civil, zone);
  } catch (error) {
    if (error instanceof AppError) {
      throw new AppError("VALIDATION_ERROR", error.safeMessage, {
        fieldErrors: { scheduledAt: "That time is not valid in the institution timezone." },
      });
    }
    throw error;
  }
}

export function meetingLinkForReschedule(submitted: string | null, existing: string | null) {
  if (submitted) return assertInterviewMeetingLink(submitted);
  return existing;
}

export function assertInterviewMeetingLink(raw: string | null | undefined) {
  if (raw == null || raw.trim() === "") return null;
  if (!isSafeHttpsMeetingUrl(raw)) {
    throw new AppError("VALIDATION_ERROR", "Enter a safe https meeting link.", {
      fieldErrors: { meetingLink: "Use an https link. javascript: and data: links are not allowed." },
    });
  }
  return new URL(raw.trim()).toString();
}
