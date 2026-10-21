import { AppError } from "@/lib/errors/app-error";
import {
  civilDateTimeToUtcIso,
  isNaiveCivilDateTime,
} from "@/lib/placement/institution-datetime";

export type StudentEmailSendMode = "SEND_NOW" | "SCHEDULE";

const MIN_LEAD_MS = 30_000;

/**
 * Resolve a student-record schedule in the institution timezone.
 * SEND_NOW ignores any client instant. SCHEDULE accepts only a naive civil
 * datetime (YYYY-MM-DDTHH:mm) and stores UTC. A missing schedule must not
 * fall through to an immediate send.
 */
export function resolveStudentEmailSchedule(input: {
  mode: StudentEmailSendMode;
  civilDateTime?: string | null;
  timeZone?: string | null;
  nowMs?: number;
}): string | null {
  if (input.mode === "SEND_NOW") return null;

  const civil = (input.civilDateTime ?? "").trim();
  if (!civil || !isNaiveCivilDateTime(civil)) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid scheduled date and time.", {
      fieldErrors: { scheduledFor: "Choose a future institution date and time." },
    });
  }

  const zone = (input.timeZone ?? "").trim();
  if (!zone) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Institution timezone must be configured before scheduling student emails.",
      { fieldErrors: { scheduledFor: "Institution timezone is not configured." } },
    );
  }

  let iso: string;
  try {
    iso = civilDateTimeToUtcIso(civil, zone);
  } catch (error) {
    if (error instanceof AppError) {
      throw new AppError("VALIDATION_ERROR", error.safeMessage, {
        fieldErrors: { scheduledFor: "That time is not valid in the institution timezone." },
      });
    }
    throw error;
  }

  const now = input.nowMs ?? Date.now();
  if (Date.parse(iso) <= now + MIN_LEAD_MS) {
    throw new AppError("VALIDATION_ERROR", "Scheduled time must be in the future.", {
      fieldErrors: { scheduledFor: "Choose a future time." },
    });
  }
  return iso;
}
