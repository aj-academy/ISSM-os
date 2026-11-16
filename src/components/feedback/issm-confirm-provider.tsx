"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { IssmClickConfirmListener } from "@/components/feedback/issm-click-confirm";
import { IssmConfirmDialog } from "@/components/feedback/issm-confirm-dialog";
import { IssmFormConfirmListener } from "@/components/feedback/issm-form-confirm";
import type { ConfirmActionType } from "@/lib/feedback/confirm-copy";

export type IssmConfirmRequest = {
  action?: ConfirmActionType;
  title?: string;
  message?: string;
  description?: string;
  recordLabel?: string;
  consequence?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type IssmConfirmApi = {
  /** Opens the global confirm dialog. Resolves true only after Confirm. */
  confirm: (request: IssmConfirmRequest) => Promise<boolean>;
};

const IssmConfirmContext = createContext<IssmConfirmApi | null>(null);

type PendingDialog = IssmConfirmRequest & {
  resolve: (value: boolean) => void;
};

export function IssmConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingDialog | null>(null);
  const [working, setWorking] = useState(false);
  const lockRef = useRef(false);
  const pendingRef = useRef<PendingDialog | null>(null);

  const close = useCallback((value: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    lockRef.current = false;
    setWorking(false);
    setPending(null);
    current?.resolve(value);
  }, []);

  const confirm = useCallback((request: IssmConfirmRequest) => {
    if (pendingRef.current || lockRef.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const next = { ...request, resolve };
      pendingRef.current = next;
      setPending(next);
    });
  }, []);

  const api = useMemo<IssmConfirmApi>(() => ({ confirm }), [confirm]);

  return (
    <IssmConfirmContext.Provider value={api}>
      <IssmFormConfirmListener />
      <IssmClickConfirmListener />
      {children}
      <IssmConfirmDialog
        open={Boolean(pending)}
        action={pending?.action ?? "CUSTOM"}
        title={pending?.title}
        message={pending?.message}
        description={pending?.description}
        recordLabel={pending?.recordLabel}
        consequence={pending?.consequence}
        confirmLabel={pending?.confirmLabel}
        cancelLabel={pending?.cancelLabel}
        pending={working}
        destructive={pending?.destructive}
        onCancel={() => {
          if (working || lockRef.current) return;
          close(false);
        }}
        onConfirm={async () => {
          if (working || lockRef.current) return;
          lockRef.current = true;
          setWorking(true);
          // UX confirm only — mutation runs in the caller after await resolves.
          close(true);
        }}
      />
    </IssmConfirmContext.Provider>
  );
}

export function useIssmConfirm(): IssmConfirmApi {
  const ctx = useContext(IssmConfirmContext);
  if (!ctx) {
    return {
      confirm: async () => {
        // Provider missing (tests / edge mounts): refuse mutation rather than silent-approve.
        return false;
      },
    };
  }
  return ctx;
}
