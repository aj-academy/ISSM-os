/**
 * Worker heartbeat + stale running-job detection.
 */

export type WorkerHeartbeat = {
  workerId: string;
  lastBeatAt: string;
  currentJobId: string | null;
  pipelinePhase: string | null;
};

export type HeartbeatStore = {
  beat(input: Omit<WorkerHeartbeat, "lastBeatAt"> & { now?: Date }): WorkerHeartbeat;
  get(workerId: string): WorkerHeartbeat | null;
  isStale(workerId: string, staleAfterMs: number, now?: Date): boolean;
};

export function createInMemoryHeartbeatStore(): HeartbeatStore {
  const map = new Map<string, WorkerHeartbeat>();
  return {
    beat(input) {
      const record: WorkerHeartbeat = {
        workerId: input.workerId,
        lastBeatAt: (input.now ?? new Date()).toISOString(),
        currentJobId: input.currentJobId,
        pipelinePhase: input.pipelinePhase,
      };
      map.set(input.workerId, record);
      return record;
    },
    get(workerId) {
      return map.get(workerId) ?? null;
    },
    isStale(workerId, staleAfterMs, now = new Date()) {
      const hit = map.get(workerId);
      if (!hit) return true;
      const last = Date.parse(hit.lastBeatAt);
      if (!Number.isFinite(last)) return true;
      return now.getTime() - last > staleAfterMs;
    },
  };
}

/** Default stale threshold: 15 minutes without heartbeat. */
export const DEFAULT_WORKER_STALE_MS = 15 * 60_000;
