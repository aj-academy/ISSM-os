"use client";

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { LeadDeskQueueCounts } from "@/lib/admissions/lead-desk-table";

type SyncPayload = {
  counts: LeadDeskQueueCounts;
  unavailable: boolean;
};

type LeadDeskQueueCountsSyncValue = {
  counts: LeadDeskQueueCounts;
  unavailable: boolean;
  /** False until streamed cards publish real KPI totals. */
  ready: boolean;
  publish: (payload: SyncPayload) => void;
};

const LeadDeskQueueCountsSyncContext = createContext<LeadDeskQueueCountsSyncValue | null>(
  null,
);

const EMPTY_COUNTS: LeadDeskQueueCounts = {
  ALL: 0,
  MY: 0,
  UNASSIGNED: 0,
  ASSIGNED: 0,
  NEEDS_FOLLOW_UP: 0,
  OVERDUE: 0,
  QUALIFIED: 0,
  CONVERTED: 0,
};

export function LeadDeskQueueCountsSyncProvider({
  children,
  initialCounts,
  initialUnavailable = false,
}: {
  children: ReactNode;
  initialCounts?: LeadDeskQueueCounts | null;
  initialUnavailable?: boolean;
}) {
  const [counts, setCounts] = useState<LeadDeskQueueCounts>(initialCounts ?? EMPTY_COUNTS);
  const [unavailable, setUnavailable] = useState(initialUnavailable);
  const [ready, setReady] = useState(false);

  const publish = useCallback((payload: SyncPayload) => {
    setCounts((prev) => {
      const keys = Object.keys(payload.counts) as Array<keyof LeadDeskQueueCounts>;
      const same = keys.every((key) => prev[key] === payload.counts[key]);
      return same ? prev : payload.counts;
    });
    setUnavailable((prev) => (prev === payload.unavailable ? prev : payload.unavailable));
    setReady((prev) => (prev ? prev : true));
  }, []);

  const value = useMemo(
    () => ({ counts, unavailable, ready, publish }),
    [counts, unavailable, ready, publish],
  );

  return (
    <LeadDeskQueueCountsSyncContext.Provider value={value}>
      {children}
    </LeadDeskQueueCountsSyncContext.Provider>
  );
}

export function useLeadDeskQueueCountsSync() {
  return useContext(LeadDeskQueueCountsSyncContext);
}

/** Publish streamed queue KPI totals into the Lead Desk table pagination total. */
export function LeadDeskQueueCountsPublisher({
  counts,
  unavailable = false,
}: {
  counts: LeadDeskQueueCounts;
  unavailable?: boolean;
}) {
  const sync = useLeadDeskQueueCountsSync();
  const publish = sync?.publish;
  useLayoutEffect(() => {
    publish?.({ counts, unavailable });
  }, [publish, counts, unavailable]);
  return null;
}
