import { formatPunchInKolkata } from "@/lib/hr/attendance-formatting";

export type HrAttendanceEventInput = {
  id: string;
  hrEmployeeId: string | null;
  vendorEmployeeCode: string;
  punchedAt: string;
  punchedAtRaw: string;
  sourceSystem: string;
  ingestedAt: string;
  employeeCode?: string | null;
  employeeName?: string | null;
  departmentName?: string | null;
  campusName?: string | null;
};

export type HrAttendanceDayRow = {
  key: string;
  employeeId: string | null;
  employeeName: string;
  employeeCode: string;
  departmentName: string | null;
  campusName: string | null;
  attendanceDate: string;
  punchTimestamps: string[];
  punchTimestampsRaw: string[];
  totalPunches: number;
  importSources: string[];
  lastImportedAt: string;
};

/** Calendar date in Asia/Kolkata as YYYY-MM-DD. Does not invent attendance status. */
export function attendanceDateInKolkata(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function buildAttendanceDayRows(events: HrAttendanceEventInput[]): HrAttendanceDayRow[] {
  const groups = new Map<string, HrAttendanceDayRow>();

  for (const event of events) {
    const attendanceDate = attendanceDateInKolkata(event.punchedAt);
    const employeeKey = event.hrEmployeeId ?? `vendor:${event.vendorEmployeeCode.toLowerCase()}`;
    const key = `${employeeKey}|${attendanceDate}`;
    const existing = groups.get(key);
    const punchLabel = formatPunchInKolkata(event.punchedAt);
    if (!existing) {
      groups.set(key, {
        key,
        employeeId: event.hrEmployeeId,
        employeeName: event.employeeName?.trim() || "Unmatched employee",
        employeeCode: event.employeeCode?.trim() || event.vendorEmployeeCode,
        departmentName: event.departmentName ?? null,
        campusName: event.campusName ?? null,
        attendanceDate,
        punchTimestamps: [punchLabel],
        punchTimestampsRaw: [event.punchedAtRaw],
        totalPunches: 1,
        importSources: [event.sourceSystem],
        lastImportedAt: event.ingestedAt,
      });
      continue;
    }
    existing.punchTimestamps.push(punchLabel);
    existing.punchTimestampsRaw.push(event.punchedAtRaw);
    existing.totalPunches += 1;
    if (!existing.importSources.includes(event.sourceSystem)) {
      existing.importSources.push(event.sourceSystem);
    }
    if (new Date(event.ingestedAt).getTime() > new Date(existing.lastImportedAt).getTime()) {
      existing.lastImportedAt = event.ingestedAt;
    }
  }

  return [...groups.values()].sort((a, b) => {
    if (a.attendanceDate === b.attendanceDate) {
      return a.employeeName.localeCompare(b.employeeName);
    }
    return a.attendanceDate < b.attendanceDate ? 1 : -1;
  });
}

export function filterAttendanceDayRows(
  rows: HrAttendanceDayRow[],
  opts: {
    q?: string;
    department?: string;
    campus?: string;
    employeeId?: string;
    dateFrom?: string;
    dateTo?: string;
  },
) {
  const q = opts.q?.trim().toLowerCase() ?? "";
  const department = opts.department?.trim().toLowerCase() ?? "";
  const campus = opts.campus?.trim().toLowerCase() ?? "";
  const employeeId = opts.employeeId?.trim() ?? "";
  return rows.filter((row) => {
    if (opts.dateFrom && row.attendanceDate < opts.dateFrom) return false;
    if (opts.dateTo && row.attendanceDate > opts.dateTo) return false;
    if (department && department !== "all") {
      const name = (row.departmentName ?? "").toLowerCase();
      if (name !== department) return false;
    }
    if (campus && campus !== "all") {
      const name = (row.campusName ?? "").toLowerCase();
      if (name !== campus) return false;
    }
    if (employeeId && employeeId !== "all") {
      if ((row.employeeId ?? "") !== employeeId) return false;
    }
    if (!q) return true;
    return (
      row.employeeName.toLowerCase().includes(q) ||
      row.employeeCode.toLowerCase().includes(q) ||
      (row.departmentName ?? "").toLowerCase().includes(q) ||
      (row.campusName ?? "").toLowerCase().includes(q)
    );
  });
}

export function paginateRows<T>(rows: T[], page: number, pageSize: number) {
  const safeSize = Math.min(100, Math.max(1, pageSize || 20));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.min(totalPages, Math.max(1, page || 1));
  const start = (safePage - 1) * safeSize;
  return {
    rows: rows.slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
  };
}
