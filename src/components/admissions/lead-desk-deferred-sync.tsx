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
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import type { LeadDeskImportBatchOption } from "@/lib/admissions/lead-filter-options";

export type LeadDeskStaffOption = {
  id: string;
  full_name: string;
  email: string;
  role_code: string;
};

export type LeadDeskProgrammeOption = {
  id: string;
  code: string;
  name: string;
};

export type LeadDeskOfferingOption = {
  id: string;
  label: string;
};

export type LeadDeskCataloguesPayload = {
  staffOptions: LeadDeskStaffOption[];
  programmes: LeadDeskProgrammeOption[];
  activeSources: AdmissionLeadSourceOption[];
  filterSources?: AdmissionLeadSourceOption[];
  importBatches?: LeadDeskImportBatchOption[];
  openOfferings: LeadDeskOfferingOption[];
  timeZone: string | null;
  secondaryError?: string;
};

type ListTotalPayload = {
  total: number;
  totalExact: boolean;
};

type LeadDeskDeferredSyncValue = {
  catalogues: LeadDeskCataloguesPayload | null;
  cataloguesReady: boolean;
  listTotal: ListTotalPayload | null;
  listTotalReady: boolean;
  publishCatalogues: (payload: LeadDeskCataloguesPayload) => void;
  publishListTotal: (payload: ListTotalPayload) => void;
};

const LeadDeskDeferredSyncContext = createContext<LeadDeskDeferredSyncValue | null>(null);

export function LeadDeskDeferredSyncProvider({ children }: { children: ReactNode }) {
  const [catalogues, setCatalogues] = useState<LeadDeskCataloguesPayload | null>(null);
  const [cataloguesReady, setCataloguesReady] = useState(false);
  const [listTotal, setListTotal] = useState<ListTotalPayload | null>(null);
  const [listTotalReady, setListTotalReady] = useState(false);

  const publishCatalogues = useCallback((payload: LeadDeskCataloguesPayload) => {
    setCatalogues(payload);
    setCataloguesReady(true);
  }, []);

  const publishListTotal = useCallback((payload: ListTotalPayload) => {
    setListTotal(payload);
    setListTotalReady(true);
  }, []);

  const value = useMemo(
    () => ({
      catalogues,
      cataloguesReady,
      listTotal,
      listTotalReady,
      publishCatalogues,
      publishListTotal,
    }),
    [
      catalogues,
      cataloguesReady,
      listTotal,
      listTotalReady,
      publishCatalogues,
      publishListTotal,
    ],
  );

  return (
    <LeadDeskDeferredSyncContext.Provider value={value}>
      {children}
    </LeadDeskDeferredSyncContext.Provider>
  );
}

export function useLeadDeskDeferredSync() {
  return useContext(LeadDeskDeferredSyncContext);
}

export function LeadDeskCataloguesPublisher({
  payload,
}: {
  payload: LeadDeskCataloguesPayload;
}) {
  const sync = useLeadDeskDeferredSync();
  const publish = sync?.publishCatalogues;
  useLayoutEffect(() => {
    publish?.(payload);
  }, [publish, payload]);
  return null;
}

export function LeadDeskListTotalPublisher({
  total,
  totalExact,
}: {
  total: number;
  totalExact: boolean;
}) {
  const sync = useLeadDeskDeferredSync();
  const publish = sync?.publishListTotal;
  useLayoutEffect(() => {
    publish?.({ total, totalExact });
  }, [publish, total, totalExact]);
  return null;
}
