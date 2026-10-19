export type GovernanceReport = {
  code: "OK" | "UNAVAILABLE" | "NOT_AUTHORIZED";
  message: string | null;
  policies: Array<Record<string, unknown>>;
  coverage: Array<Record<string, unknown>>;
  activeHolds: Array<Record<string, unknown>>;
  pendingHolds: Array<Record<string, unknown>>;
  pendingHoldReviews: Array<Record<string, unknown>>;
  blockedDeletionRequests: Array<Record<string, unknown>>;
  expiringRetention: Array<Record<string, unknown>>;
  pendingReleaseApprovals: Array<Record<string, unknown>>;
  policiesAwaitingApproval: Array<Record<string, unknown>>;
  physicalPurgeAuthorized: false;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asRows(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value
    .map((row) => asRecord(row))
    .filter((row): row is Record<string, unknown> => Boolean(row));
}

export function parseGovernanceReport(value: unknown): GovernanceReport {
  const record = asRecord(value);
  const codeRaw = String(record?.code ?? "UNAVAILABLE");
  const code =
    codeRaw === "OK" || codeRaw === "NOT_AUTHORIZED" ? codeRaw : "UNAVAILABLE";
  return {
    code,
    message: typeof record?.message === "string" ? record.message : null,
    policies: code === "OK" ? asRows(record?.policies) : [],
    coverage: code === "OK" ? asRows(record?.coverage) : [],
    activeHolds: code === "OK" ? asRows(record?.activeHolds) : [],
    pendingHolds: code === "OK" ? asRows(record?.pendingHolds) : [],
    pendingHoldReviews: code === "OK" ? asRows(record?.pendingHoldReviews) : [],
    blockedDeletionRequests: code === "OK" ? asRows(record?.blockedDeletionRequests) : [],
    expiringRetention: code === "OK" ? asRows(record?.expiringRetention) : [],
    pendingReleaseApprovals: code === "OK" ? asRows(record?.pendingReleaseApprovals) : [],
    policiesAwaitingApproval: code === "OK" ? asRows(record?.policiesAwaitingApproval) : [],
    physicalPurgeAuthorized: false,
  };
}
