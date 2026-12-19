"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type AcademicToastTone = "success" | "error" | "warning" | "info";

export type AcademicToastInput = {
  tone?: AcademicToastTone;
  message: string;
  durationMs?: number;
};

type ToastItem = {
  id: string;
  tone: AcademicToastTone;
  message: string;
  durationMs: number;
};

type AcademicToastApi = {
  push: (input: AcademicToastInput) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  warning: (message: string) => void;
  info: (message: string) => void;
};

const AcademicToastContext = createContext<AcademicToastApi | null>(null);

const DEFAULT_DURATION: Record<AcademicToastTone, number> = {
  success: 3500,
  error: 6000,
  warning: 4500,
  info: 4000,
};

function toneClasses(tone: AcademicToastTone) {
  switch (tone) {
    case "success":
      return "border-emerald-200 bg-emerald-50 text-emerald-950";
    case "error":
      return "border-red-200 bg-red-50 text-red-950";
    case "warning":
      return "border-amber-200 bg-amber-50 text-amber-950";
    default:
      return "border-[var(--issm-line)] bg-white text-[var(--issm-ink)]";
  }
}

function ToneIcon({ tone }: { tone: AcademicToastTone }) {
  const label =
    tone === "success" ? "✓" : tone === "error" ? "✕" : tone === "warning" ? "!" : "i";
  return (
    <span
      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current/20 text-[11px] font-bold"
      aria-hidden
    >
      {label}
    </span>
  );
}

export function AcademicToastProvider({
  children,
  defaultDurationMs,
}: {
  children: ReactNode;
  /**
   * When set, every tone uses this duration unless `push({ durationMs })` overrides.
   * Admissions mounts a nested provider with 2000ms; Academics/Placements keep defaults.
   */
  defaultDurationMs?: number;
}) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (input: AcademicToastInput) => {
      const tone = input.tone ?? "info";
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const durationMs =
        input.durationMs ?? defaultDurationMs ?? DEFAULT_DURATION[tone];
      setItems((prev) => {
        // One final notification per burst — replace same-tone duplicates with identical message.
        const withoutDup = prev.filter((item) => !(item.tone === tone && item.message === input.message));
        return [...withoutDup.slice(-2), { id, tone, message: input.message, durationMs }];
      });
      if (durationMs > 0) {
        const timer = setTimeout(() => dismiss(id), durationMs);
        timers.current.set(id, timer);
      }
    },
    [defaultDurationMs, dismiss],
  );

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      for (const timer of activeTimers.values()) clearTimeout(timer);
      activeTimers.clear();
    };
  }, []);

  const api = useMemo<AcademicToastApi>(
    () => ({
      push,
      success: (message) => push({ tone: "success", message }),
      error: (message) => push({ tone: "error", message }),
      warning: (message) => push({ tone: "warning", message }),
      info: (message) => push({ tone: "info", message }),
    }),
    [push],
  );

  return (
    <AcademicToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed right-3 top-3 z-[80] flex w-[min(100vw-1.5rem,22rem)] flex-col gap-2 sm:right-4 sm:top-4"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.tone === "error" ? "alert" : "status"}
            aria-live={item.tone === "error" ? "assertive" : "polite"}
            className={`pointer-events-auto flex items-start gap-2 rounded-md border px-3 py-2 shadow-sm ${toneClasses(item.tone)}`}
          >
            <ToneIcon tone={item.tone} />
            <p className="flex-1 text-[13px] font-medium leading-snug">{item.message}</p>
            <button
              type="button"
              className="shrink-0 rounded px-1 text-[14px] leading-none opacity-70 hover:opacity-100"
              aria-label="Dismiss notification"
              onClick={() => dismiss(item.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </AcademicToastContext.Provider>
  );
}

export function useAcademicToast(): AcademicToastApi {
  const ctx = useContext(AcademicToastContext);
  if (!ctx) {
    // Safe no-op outside provider (unit tests / edge mounts).
    return {
      push: () => undefined,
      success: () => undefined,
      error: () => undefined,
      warning: () => undefined,
      info: () => undefined,
    };
  }
  return ctx;
}

/** Map technical/safe action messages into short business language when needed. */
export function academicFeedbackMessage(
  message: string | null | undefined,
  fallback: string,
): string {
  const raw = (message ?? "").trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  // Preserve specific Academic Setup archive / campus / dependency guidance.
  if (
    lower.includes("cannot archive") ||
    lower.includes("cannot deactivate") ||
    lower.includes("cannot delete") ||
    lower.includes("cannot restore") ||
    lower.includes("institution-wide") ||
    lower.includes("deleted successfully") ||
    lower.includes("archive ") ||
    lower.includes("archived successfully") ||
    lower.includes("another campus") ||
    lower.includes("campus scope") ||
    lower.includes("select a campus") ||
    lower.includes("active student") ||
    lower.includes("active faculty") ||
    lower.includes("active mentor") ||
    lower.includes("class teacher") ||
    lower.includes("timetable") ||
    lower.includes("dependent") ||
    lower.includes("referenced by other academic") ||
    lower.includes("manage this record")
  ) {
    return raw.length <= 240 ? raw : `${raw.slice(0, 237)}...`;
  }
  if (
    lower.includes("permission") ||
    lower.includes("forbidden") ||
    lower.includes("unauthorized") ||
    lower.includes("not allowed")
  ) {
    return "You do not have permission to manage this record.";
  }
  if (lower.includes("duplicate") || lower.includes("already exists") || lower.includes("unique")) {
    return "This record already exists.";
  }
  if (lower.includes("conflict") || lower.includes("overlap")) {
    return raw.length <= 180 ? raw : "This change conflicts with an existing record.";
  }
  if (
    lower.includes("supabase") ||
    lower.includes("postgres") ||
    lower.includes("rls") ||
    lower.includes("policy") ||
    lower.includes("stack") ||
    lower.includes("sql")
  ) {
    return fallback;
  }
  return raw.length <= 200 ? raw : fallback;
}
