"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { MoodPrivacyNotice } from "@/components/wellbeing/mood-privacy-notice";
import {
  STAFF_MOOD_COMMENT_MAX,
  STAFF_MOOD_OPTIONS,
  moodCheckinSessionKey,
  type StaffMoodScore,
} from "@/lib/wellbeing/mood-checkin";
import { cn } from "@/lib/utils";
import {
  getStaffMoodTodayStatusAction,
  skipStaffMoodCheckinAction,
  submitStaffMoodCheckinAction,
} from "@/server/actions/staff-mood-checkin";

function readSessionFlag(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeSessionFlag(key: string) {
  try {
    window.sessionStorage.setItem(key, "1");
  } catch {
    // Ignore storage failures — server uniqueness still prevents duplicates.
  }
}

/**
 * Non-blocking first-login-of-day mood prompt.
 * Mounted after dashboard chrome; never gates auth or route rendering.
 */
export function DailyMoodCheckinDialog() {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [checkinDate, setCheckinDate] = useState<string | null>(null);
  const [userKey, setUserKey] = useState<string | null>(null);
  const [moodScore, setMoodScore] = useState<StaffMoodScore | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const dismissLocally = useCallback((date: string, key: string) => {
    writeSessionFlag(moodCheckinSessionKey(key, date));
    setOpen(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Defer prompt until after first paint so login/dashboard stay responsive.
    const timer = window.setTimeout(() => {
      startTransition(async () => {
        const result = await getStaffMoodTodayStatusAction();
        if (cancelled || !result.ok || !result.today) return;
        const today = result.today;
        if (!today.enabled || !today.eligible || !today.shouldPrompt || today.status !== "READY") {
          return;
        }

        if (readSessionFlag(moodCheckinSessionKey(today.userId, today.checkinDate))) return;

        setUserKey(today.userId);
        setCheckinDate(today.checkinDate);
        setOpen(true);
      });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = panel.querySelectorAll<HTMLElement>(
      'button:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    );
    focusable[0]?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (checkinDate && userKey) dismissLocally(checkinDate, userKey);
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const nodes = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open, checkinDate, userKey, dismissLocally]);

  function onSkip() {
    if (!checkinDate || !userKey || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await skipStaffMoodCheckinAction();
      if (!result.ok && result.code !== "DUPLICATE") {
        setError(result.message);
        return;
      }
      writeSessionFlag(moodCheckinSessionKey(userKey, checkinDate));
      setDoneMessage(result.ok ? result.message : "Already recorded for today.");
      setOpen(false);
    });
  }

  function onSubmit() {
    if (!checkinDate || !userKey || pending) return;
    if (moodScore == null) {
      setError("Select how you are feeling today.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await submitStaffMoodCheckinAction({
        moodScore,
        comment,
      });
      if (!result.ok && result.code !== "DUPLICATE") {
        setError(result.message);
        return;
      }
      writeSessionFlag(moodCheckinSessionKey(userKey, checkinDate));
      setDoneMessage(result.ok ? result.message : "Already recorded for today.");
      setOpen(false);
    });
  }

  if (!open && !doneMessage) return null;

  if (!open && doneMessage) {
    return (
      <div
        className="pointer-events-none fixed bottom-4 left-1/2 z-[70] w-[min(92vw,24rem)] -translate-x-1/2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3 text-center text-sm text-[var(--issm-ink)] shadow-lg"
        role="status"
      >
        {doneMessage}{" "}
        <Link
          href="/account/wellbeing"
          className="pointer-events-auto font-semibold text-[var(--issm-brand)] underline-offset-2 hover:underline"
        >
          View history
        </Link>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-[var(--issm-ink)]/35"
        aria-label="Dismiss daily check-in"
        onClick={() => {
          if (checkinDate && userKey) dismissLocally(checkinDate, userKey);
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative z-[81] flex max-h-[92vh] w-full flex-col overflow-auto rounded-t-2xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-5 shadow-xl sm:max-w-md sm:rounded-xl"
      >
        <h2 id={titleId} className="text-lg font-bold text-[var(--issm-ink)]">
          Daily Check-in
        </h2>
        <p id={descId} className="mt-1 text-sm text-[var(--issm-muted)]">
          How are you feeling today? Optional — this does not block your dashboard.
        </p>
        <div className="mt-3">
          <MoodPrivacyNotice />
        </div>

        <div
          className="mt-4 grid grid-cols-5 gap-2"
          role="radiogroup"
          aria-label="How are you feeling today?"
        >
          {STAFF_MOOD_OPTIONS.map((option) => {
            const selected = moodScore === option.score;
            return (
              <button
                key={option.score}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${option.score}. ${option.label}`}
                title={option.label}
                disabled={pending}
                onClick={() => setMoodScore(option.score)}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-center transition-colors",
                  selected
                    ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft,color-mix(in_srgb,var(--issm-brand)_12%,white))]"
                    : "border-[var(--issm-line)] bg-[var(--issm-surface)] hover:bg-[var(--issm-surface-muted)]",
                )}
              >
                <span className="text-2xl leading-none" aria-hidden="true">
                  {option.emoji}
                </span>
                <span className="text-[10px] font-semibold leading-tight text-[var(--issm-ink)] sm:text-[11px]">
                  {option.label}
                </span>
              </button>
            );
          })}
        </div>

        <label className="mt-4 block text-sm font-semibold text-[var(--issm-ink)]" htmlFor="mood-comment">
          Comments <span className="font-normal text-[var(--issm-muted)]">(optional)</span>
        </label>
        <textarea
          id="mood-comment"
          value={comment}
          maxLength={STAFF_MOOD_COMMENT_MAX}
          disabled={pending}
          onChange={(event) => setComment(event.target.value)}
          rows={3}
          placeholder="Anything you’d like to note for yourself…"
          className="mt-1 w-full resize-y rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-sm text-[var(--issm-ink)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />

        {error ? (
          <p className="mt-3 text-sm text-[var(--issm-danger)]" role="alert">
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" disabled={pending} onClick={onSkip}>
            Skip
          </Button>
          <Button type="button" disabled={pending} onClick={onSubmit}>
            Submit
          </Button>
        </div>

        <p className="mt-3 text-center text-xs text-[var(--issm-muted)]">
          <Link href="/account/wellbeing" className="underline-offset-2 hover:underline">
            View your check-in history
          </Link>
        </p>
      </div>
    </div>
  );
}
