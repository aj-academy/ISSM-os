import { isGlobalSuperAdminRole, isModuleAdminRole, type RoleCode } from "@/types/roles";

export const DIRECT_FACULTY_TITLE_MIN = 3;

export function canSendDirectFacultyNotifications(roles: RoleCode[]): boolean {
  return (
    isGlobalSuperAdminRole(roles) ||
    isModuleAdminRole(roles) ||
    roles.includes("FACULTY_COORDINATOR")
  );
}
export const DIRECT_FACULTY_TITLE_MAX = 140;
export const DIRECT_FACULTY_MESSAGE_MIN = 5;
export const DIRECT_FACULTY_MESSAGE_MAX = 1000;
export const DIRECT_FACULTY_IDEMPOTENCY_MIN = 16;
export const DIRECT_FACULTY_IDEMPOTENCY_MAX = 64;

export type DirectFacultySelectionMode = "ALL" | "SELECTED";

export type AuthorizedFacultyRecipient = {
  facultyProfileId: string;
  userId: string;
  employeeId: string;
  fullName: string;
  department: string | null;
  designation: string | null;
  facultyRole: string;
  campusIds: string[];
  campusNames: string[];
};

export type SentDirectFacultyRecipientStatus = {
  userId: string;
  facultyProfileId: string | null;
  fullName: string;
  employeeId: string;
  campusNames: string[];
  deliveredAt: string;
  readAt: string | null;
};

export type SentDirectFacultyNotification = {
  eventId: string;
  title: string;
  bodyText: string;
  ctaPath: string | null;
  createdAt: string;
  senderUserId: string | null;
  senderName: string;
  selectionMode: DirectFacultySelectionMode;
  recipientCount: number;
  deliveredCount: number;
  readCount: number;
  unreadCount: number;
  recipients: SentDirectFacultyRecipientStatus[];
};

export type SendDirectFacultyResult = {
  eventId: string;
  recipientCount: number;
  deduplicated: boolean;
};

export const SAFE_FACULTY_DESTINATION_PRESETS: ReadonlyArray<{
  label: string;
  path: string;
}> = [
  { label: "Faculty Notifications (Default)", path: "/academics/faculty/notifications" },
  { label: "Faculty Dashboard", path: "/academics/faculty" },
  { label: "Timetable", path: "/academics/faculty/timetable" },
  { label: "Assessments", path: "/academics/faculty/assessments" },
  { label: "Marks", path: "/academics/faculty/marks" },
  { label: "Attendance", path: "/academics/faculty/attendance" },
  { label: "Teaching Materials & Documents", path: "/academics/faculty/documents" },
  { label: "Class Students", path: "/academics/faculty/class-students" },
  { label: "Mentees", path: "/academics/faculty/mentees" },
  { label: "Announcements", path: "/academics/faculty/announcements" },
  { label: "Faculty Profile", path: "/academics/faculty/profile" },
];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_REGEX = /^[A-Za-z0-9_-]{16,64}$/;
const SAFE_FACULTY_PATH_REGEX = /^\/academics\/faculty(?:\/[a-z0-9-]+)*$/;
const UNSAFE_MARKUP_REGEX = /(<|>|javascript:|data:text\/html|vbscript:|on[a-z]+\s*=)/i;

export function containsUnsafeMarkup(raw: string): boolean {
  return UNSAFE_MARKUP_REGEX.test(raw);
}

export function normalizeNotificationText(raw: string): string {
  return String(raw ?? "")
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[\t ]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function validateDirectFacultyDestination(raw: string | null | undefined): {
  valid: boolean;
  path: string | null;
  error?: string;
} {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) {
    return { valid: true, path: null };
  }
  if (
    trimmed.includes("..") ||
    trimmed.includes("//") ||
    trimmed.includes("\\") ||
    containsUnsafeMarkup(trimmed) ||
    !SAFE_FACULTY_PATH_REGEX.test(trimmed)
  ) {
    return {
      valid: false,
      path: null,
      error: "Destination link must be a safe internal Faculty Academics path starting with /academics/faculty.",
    };
  }
  return { valid: true, path: trimmed };
}

export type ValidatedDirectFacultyInput = {
  selectionMode: DirectFacultySelectionMode;
  facultyProfileIds: string[];
  title: string;
  message: string;
  ctaPath: string | null;
  idempotencyKey: string;
  campusId: string | null;
};

export function validateDirectFacultyNotificationInput(raw: {
  selectionMode?: unknown;
  facultyProfileIds?: unknown;
  title?: unknown;
  message?: unknown;
  ctaPath?: unknown;
  idempotencyKey?: unknown;
  campusId?: unknown;
}):
  | { ok: true; data: ValidatedDirectFacultyInput }
  | { ok: false; error: string } {
  const modeRaw = String(raw.selectionMode ?? "").trim().toUpperCase();
  if (modeRaw !== "ALL" && modeRaw !== "SELECTED") {
    return { ok: false, error: "Choose whether to notify selected faculty or all authorized faculty." };
  }
  const selectionMode = modeRaw as DirectFacultySelectionMode;

  const title = normalizeNotificationText(String(raw.title ?? "")).replace(/\n+/g, " ");
  if (title.length < DIRECT_FACULTY_TITLE_MIN || title.length > DIRECT_FACULTY_TITLE_MAX) {
    return {
      ok: false,
      error: `Title must be between ${DIRECT_FACULTY_TITLE_MIN} and ${DIRECT_FACULTY_TITLE_MAX} characters.`,
    };
  }
  if (containsUnsafeMarkup(title)) {
    return { ok: false, error: "Title cannot contain HTML tags or script content." };
  }

  const message = normalizeNotificationText(String(raw.message ?? ""));
  if (message.length < DIRECT_FACULTY_MESSAGE_MIN || message.length > DIRECT_FACULTY_MESSAGE_MAX) {
    return {
      ok: false,
      error: `Message must be between ${DIRECT_FACULTY_MESSAGE_MIN} and ${DIRECT_FACULTY_MESSAGE_MAX} characters.`,
    };
  }
  if (containsUnsafeMarkup(message)) {
    return { ok: false, error: "Message cannot contain HTML tags or script content." };
  }

  const destCheck = validateDirectFacultyDestination(
    typeof raw.ctaPath === "string" ? raw.ctaPath : null,
  );
  if (!destCheck.valid) {
    return { ok: false, error: destCheck.error ?? "Invalid destination link." };
  }

  const idempotencyKey = String(raw.idempotencyKey ?? "").trim();
  if (!IDEMPOTENCY_REGEX.test(idempotencyKey)) {
    return {
      ok: false,
      error: "A valid submission idempotency key is required.",
    };
  }

  let facultyProfileIds: string[] = [];
  if (selectionMode === "SELECTED") {
    if (!Array.isArray(raw.facultyProfileIds) || raw.facultyProfileIds.length === 0) {
      return { ok: false, error: "Select at least one authorized faculty member." };
    }
    const deduped = new Set<string>();
    for (const item of raw.facultyProfileIds) {
      const id = String(item ?? "").trim();
      if (!UUID_REGEX.test(id)) {
        return { ok: false, error: "One or more selected faculty identifiers are invalid." };
      }
      deduped.add(id);
    }
    facultyProfileIds = [...deduped];
  }

  let campusId: string | null = null;
  if (raw.campusId !== undefined && raw.campusId !== null && String(raw.campusId).trim() !== "") {
    const candidate = String(raw.campusId).trim();
    if (!UUID_REGEX.test(candidate)) {
      return { ok: false, error: "Invalid campus filter." };
    }
    campusId = candidate;
  }

  return {
    ok: true,
    data: {
      selectionMode,
      facultyProfileIds,
      title,
      message,
      ctaPath: destCheck.path,
      idempotencyKey,
      campusId,
    },
  };
}
