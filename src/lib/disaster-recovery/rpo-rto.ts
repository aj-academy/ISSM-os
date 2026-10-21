/**
 * Phase 6C — RPO/RTO targets and lab measurements.
 * Lab results are never claimed as a production SLA.
 */

export type RpoRtoTargets = {
  /** Maximum acceptable data-loss window (ms). */
  targetRpoMs: number;
  /** Maximum acceptable restore duration (ms). */
  targetRtoMs: number;
};

export type RpoRtoMeasurement = {
  measuredAt: string;
  /** Age of recovery point relative to now (ms). Null when unknown. */
  recoveryPointAgeMs: number | null;
  /** Wall-clock restore duration from lab drill (ms). Null when not measured. */
  measuredRestoreDurationMs: number | null;
  targetRpoMs: number;
  targetRtoMs: number;
  rpoWithinTarget: boolean | null;
  rtoWithinTarget: boolean | null;
  notes: string[];
};

export const DEFAULT_RPO_RTO_TARGETS: RpoRtoTargets = {
  targetRpoMs: 24 * 60 * 60_000, // 24h suggested default
  targetRtoMs: 4 * 60 * 60_000, // 4h suggested default
};

export function loadRpoRtoTargets(
  env: Record<string, string | undefined> = process.env,
): RpoRtoTargets {
  const rpoHours = Number(env.ISSM_BACKUP_TARGET_RPO_HOURS ?? "");
  const rtoHours = Number(env.ISSM_BACKUP_TARGET_RTO_HOURS ?? "");
  return {
    targetRpoMs:
      Number.isFinite(rpoHours) && rpoHours > 0
        ? Math.floor(rpoHours * 60 * 60_000)
        : DEFAULT_RPO_RTO_TARGETS.targetRpoMs,
    targetRtoMs:
      Number.isFinite(rtoHours) && rtoHours > 0
        ? Math.floor(rtoHours * 60 * 60_000)
        : DEFAULT_RPO_RTO_TARGETS.targetRtoMs,
  };
}

export function measureRpoRto(input: {
  lastSuccessfulBackupAt: string | null;
  measuredRestoreDurationMs: number | null;
  targets?: RpoRtoTargets;
  now?: Date;
}): RpoRtoMeasurement {
  const targets = input.targets ?? DEFAULT_RPO_RTO_TARGETS;
  const now = input.now ?? new Date();
  const notes = [
    "Measurements from lab/synthetic drills are not a production SLA.",
    "Target RPO/RTO are configurable operator goals, not contractual guarantees.",
  ];

  let recoveryPointAgeMs: number | null = null;
  if (input.lastSuccessfulBackupAt) {
    const ts = Date.parse(input.lastSuccessfulBackupAt);
    if (Number.isFinite(ts)) {
      recoveryPointAgeMs = Math.max(0, now.getTime() - ts);
    } else {
      notes.push("lastSuccessfulBackupAt was not a parseable timestamp.");
    }
  } else {
    notes.push("No offsite-verified backup timestamp available.");
  }

  const rpoWithinTarget =
    recoveryPointAgeMs === null ? null : recoveryPointAgeMs <= targets.targetRpoMs;
  const rtoWithinTarget =
    input.measuredRestoreDurationMs === null
      ? null
      : input.measuredRestoreDurationMs <= targets.targetRtoMs;

  return {
    measuredAt: now.toISOString(),
    recoveryPointAgeMs,
    measuredRestoreDurationMs: input.measuredRestoreDurationMs,
    targetRpoMs: targets.targetRpoMs,
    targetRtoMs: targets.targetRtoMs,
    rpoWithinTarget,
    rtoWithinTarget,
    notes,
  };
}

export function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "NOT MEASURED";
  if (ms < 1000) return `${ms}ms`;
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.round((min / 60) * 10) / 10;
  return `${hr}h`;
}
