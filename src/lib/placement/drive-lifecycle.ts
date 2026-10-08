import { AppError } from "@/lib/errors/app-error";
import {
  PLACEMENT_DRIVE_STATUSES,
  type PlacementDriveStatus,
} from "@/types/placement";

export const ALLOWED_DRIVE_TRANSITIONS: Record<PlacementDriveStatus, PlacementDriveStatus[]> = {
  DRAFT: ["OPEN", "CANCELLED"],
  OPEN: ["REGISTRATION_CLOSED", "CANCELLED"],
  REGISTRATION_CLOSED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export const DRIVE_AUDIT_ACTION: Record<
  Exclude<PlacementDriveStatus, "DRAFT">,
  | "PLACEMENT_DRIVE_OPENED"
  | "PLACEMENT_DRIVE_REGISTRATION_CLOSED"
  | "PLACEMENT_DRIVE_STARTED"
  | "PLACEMENT_DRIVE_COMPLETED"
  | "PLACEMENT_DRIVE_CANCELLED"
> = {
  OPEN: "PLACEMENT_DRIVE_OPENED",
  REGISTRATION_CLOSED: "PLACEMENT_DRIVE_REGISTRATION_CLOSED",
  IN_PROGRESS: "PLACEMENT_DRIVE_STARTED",
  COMPLETED: "PLACEMENT_DRIVE_COMPLETED",
  CANCELLED: "PLACEMENT_DRIVE_CANCELLED",
};

export function isPlacementDriveStatus(value: string): value is PlacementDriveStatus {
  return (PLACEMENT_DRIVE_STATUSES as readonly string[]).includes(value);
}

export function canTransitionDrive(from: PlacementDriveStatus, to: PlacementDriveStatus) {
  return ALLOWED_DRIVE_TRANSITIONS[from].includes(to);
}

export function assertCanTransitionDrive(from: PlacementDriveStatus, to: PlacementDriveStatus) {
  if (!canTransitionDrive(from, to)) {
    throw new AppError("VALIDATION_ERROR", `Cannot change a ${from} drive to ${to}.`);
  }
}

export function assertDraftEditable(status: PlacementDriveStatus) {
  if (status !== "DRAFT") {
    throw new AppError("VALIDATION_ERROR", "Only a DRAFT drive can be edited.");
  }
}

/** Requirement/schedule updates remain allowed while the drive is draft or open. */
export function assertDriveUpdatable(status: PlacementDriveStatus) {
  if (status !== "DRAFT" && status !== "OPEN") {
    throw new AppError("VALIDATION_ERROR", "Only a draft or open drive can be updated.");
  }
}

export function parseInstant(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export { formatInstantInTimeZone as formatDriveDateTime, utcIsoToCivilDateTime as toDateTimeLocalValue } from "@/lib/placement/institution-datetime";

export function assertDriveSchedule(input: {
  registrationOpensAt: string | null;
  registrationDeadline: string | null;
  driveStartAt: string | null;
  driveEndAt: string | null;
  requireOpenFields?: boolean;
  now?: Date;
}) {
  const opens = parseInstant(input.registrationOpensAt);
  const deadline = parseInstant(input.registrationDeadline);
  const start = parseInstant(input.driveStartAt);
  const end = parseInstant(input.driveEndAt);

  if (input.requireOpenFields) {
    if (opens === null) {
      throw new AppError("VALIDATION_ERROR", "Registration opening time is required to open a drive.", {
        fieldErrors: { registrationOpensAt: "Required to open a drive." },
      });
    }
    if (deadline === null) {
      throw new AppError("VALIDATION_ERROR", "Registration deadline is required to open a drive.", {
        fieldErrors: { registrationDeadline: "Required to open a drive." },
      });
    }
    if (start === null) {
      throw new AppError("VALIDATION_ERROR", "Drive start is required to open a drive.", {
        fieldErrors: { driveStartAt: "Required to open a drive." },
      });
    }
  }

  if (opens !== null && deadline !== null && !(deadline > opens)) {
    throw new AppError("VALIDATION_ERROR", "Registration deadline must be after registration opens.", {
      fieldErrors: { registrationDeadline: "Must be after registration opens." },
    });
  }
  if (deadline !== null && start !== null && !(start >= deadline)) {
    throw new AppError("VALIDATION_ERROR", "Drive start cannot precede the registration deadline.", {
      fieldErrors: { driveStartAt: "Must be on or after the registration deadline." },
    });
  }
  if (end !== null && start !== null && !(end >= start)) {
    throw new AppError("VALIDATION_ERROR", "Drive end must be on or after drive start.", {
      fieldErrors: { driveEndAt: "Must be on or after drive start." },
    });
  }
  if (input.requireOpenFields && deadline !== null) {
    const now = (input.now ?? new Date()).getTime();
    if (!(deadline > now)) {
      throw new AppError("VALIDATION_ERROR", "Registration deadline must be in the future to open a drive.", {
        fieldErrors: { registrationDeadline: "Must be in the future." },
      });
    }
  }
}
