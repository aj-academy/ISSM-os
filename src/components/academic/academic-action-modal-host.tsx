"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { AcademicDiscardChangesDialog } from "@/components/academic/academic-confirm-dialog";
import { useUnsavedChangesGuard } from "@/components/academic/use-unsaved-changes-guard";

export type AcademicActionModalState = {
  kind: string;
  id: string;
  title: string;
  subtitle?: string;
  meta?: Record<string, string>;
};

type HostContextValue = {
  open: (next: AcademicActionModalState) => void;
  close: () => void;
  setDirty: (dirty: boolean) => void;
  state: AcademicActionModalState | null;
};

const AcademicActionModalContext = createContext<HostContextValue | null>(null);

export function useAcademicActionModal() {
  const ctx = useContext(AcademicActionModalContext);
  if (!ctx) {
    throw new Error("useAcademicActionModal must be used within AcademicActionModalHost");
  }
  return ctx;
}

export function useOptionalAcademicActionModal() {
  return useContext(AcademicActionModalContext);
}

/**
 * List-scoped host: open Actions in a large modal without leaving the table.
 * Preserves list URL filters/pagination; refreshes list data after mutations.
 */
export function AcademicActionModalHost({
  children,
  renderContent,
}: {
  children: ReactNode;
  renderContent: (args: {
    state: AcademicActionModalState;
    close: () => void;
    setDirty: (dirty: boolean) => void;
    onSuccess: () => void;
  }) => ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<AcademicActionModalState | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guard = useUnsavedChangesGuard(dirty);

  const closeNow = useCallback(() => {
    setState(null);
    setDirty(false);
    setError(null);
    setLoading(false);
  }, []);

  const close = useCallback(() => {
    guard.requestClose(closeNow);
  }, [closeNow, guard]);

  const open = useCallback((next: AcademicActionModalState) => {
    setError(null);
    setDirty(false);
    setLoading(false);
    setState(next);
  }, []);

  const onSuccess = useCallback(() => {
    setDirty(false);
    closeNow();
    router.refresh();
  }, [closeNow, router]);

  const value = useMemo(
    () => ({
      open,
      close,
      setDirty,
      state,
    }),
    [open, close, state],
  );

  return (
    <AcademicActionModalContext.Provider value={value}>
      {children}
      {state ? (
        <AcademicsLargeModal
          title={state.title}
          subtitle={state.subtitle}
          onClose={closeNow}
          beforeClose={guard.beforeClose}
          loading={loading}
          error={error}
          onRetry={
            error
              ? () => {
                  setError(null);
                  setLoading(true);
                  // Content panels own their own load; flip loading off via remount key.
                  setState({ ...state });
                  setLoading(false);
                }
              : undefined
          }
        >
          {renderContent({
            state,
            close,
            setDirty,
            onSuccess,
          })}
        </AcademicsLargeModal>
      ) : null}
      {guard.discardOpen ? (
        <AcademicDiscardChangesDialog onKeepEditing={guard.keepEditing} onDiscard={guard.discard} />
      ) : null}
    </AcademicActionModalContext.Provider>
  );
}
