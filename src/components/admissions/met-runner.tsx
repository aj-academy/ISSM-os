"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  MET_ANSWER_MAX_LENGTH,
  formatMetCountdown,
  metSecondsRemaining,
  type MetPublicView,
  type MetResultSummary,
  type MetRunnerQuestion,
  type MetRunnerSession,
  type MetUnavailableReason,
} from "@/lib/admissions/met-runner";
import { HtmlExamFrame } from "@/components/admissions/html-exam-frame";
import { getMetIncidentBanner, type MetIncidentAction } from "@/lib/admissions/met-incidents";
import { storeMetMonitoringSnapshotAction } from "@/server/actions/admissions-assessment-monitoring";
import { recordMetMonitoringEventAction } from "@/server/actions/admissions-met-runner";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { IssmPendingLabel } from "@/components/ux/issm-loader";
import {
  saveMetAnswerAction,
  startMetAttemptAction,
  submitMetAttemptAction,
} from "@/server/actions/admissions-met-runner";

type Phase =
  | { kind: "INTRO" }
  | { kind: "RUNNING"; session: MetRunnerSession }
  | { kind: "DONE"; summary: MetResultSummary }
  | { kind: "UNAVAILABLE"; reason: MetUnavailableReason; message: string };

type SaveState = "idle" | "saving" | "saved" | "error";

const AUTOSAVE_TEXT_MS = 900;
const AUTOSAVE_CHOICE_MS = 250;

function initialPhase(view: MetPublicView): Phase {
  if (view.state === "COMPLETED") return { kind: "DONE", summary: view.summary };
  if (view.state === "UNAVAILABLE") {
    return { kind: "UNAVAILABLE", reason: view.reason, message: view.message };
  }
  return { kind: "INTRO" };
}

function formatDateTime(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return formatDisplayDateTime(date);
}

export function MetRunner({ token, initialView }: { token: string; initialView: MetPublicView }) {
  const [phase, setPhase] = useState<Phase>(() => initialPhase(initialView));
  const [starting, setStarting] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const errorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (errors.length > 0) errorRef.current?.focus();
  }, [errors]);

  const start = async () => {
    setStarting(true);
    setErrors([]);
    const response = await startMetAttemptAction(token);
    setStarting(false);
    if (!response.ok) {
      setErrors([response.message]);
      return;
    }
    const result = response.result;
    if (result.state === "IN_PROGRESS") setPhase({ kind: "RUNNING", session: result.session });
    else if (result.state === "COMPLETED") setPhase({ kind: "DONE", summary: result.summary });
    else setPhase({ kind: "UNAVAILABLE", reason: result.reason, message: result.message });
  };

  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        ISSM College OS · Online admission test
      </p>

      {phase.kind === "INTRO" ? (
        <Intro
          token={token}
          view={initialView}
          starting={starting}
          errors={errors}
          errorRef={errorRef}
          onStart={start}
        />
      ) : null}

      {phase.kind === "RUNNING" && phase.session.deliveryMode === "HTML" && phase.session.htmlDocument ? (
        <HtmlExamFrame
          token={token}
          title={phase.session.title}
          htmlDocument={phase.session.htmlDocument}
          deadlineAt={phase.session.deadlineAt}
          serverNow={phase.session.serverNow}
          monitorTabSwitch={phase.session.monitorTabSwitch}
          monitorFullscreen={phase.session.monitorFullscreen}
          initialIncidentCount={phase.session.tabSwitchIncidentCount ?? 0}
          onDone={(summary) => setPhase({ kind: "DONE", summary })}
          onUnavailable={(reason, message) => setPhase({ kind: "UNAVAILABLE", reason, message })}
        />
      ) : null}

      {phase.kind === "RUNNING" && phase.session.deliveryMode !== "HTML" ? (
        <Running
          token={token}
          session={phase.session}
          onDone={(summary) => setPhase({ kind: "DONE", summary })}
          onUnavailable={(reason, message) => setPhase({ kind: "UNAVAILABLE", reason, message })}
        />
      ) : null}

      {phase.kind === "DONE" ? <Done summary={phase.summary} /> : null}

      {phase.kind === "UNAVAILABLE" ? (
        <section className="mt-6 rounded-lg border p-6" role="status">
          <h1 className="text-xl font-semibold">
            {phase.reason === "NOT_YET" ? "Test not open yet" : "Test unavailable"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{phase.message}</p>
          {phase.reason === "NOT_YET" && formatDateTime(initialView.availableFrom) ? (
            <p className="mt-2 text-sm">
              Opens: <strong>{formatDateTime(initialView.availableFrom)}</strong>
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function ErrorSummary({
  errors,
  errorRef,
  links,
}: {
  errors: string[];
  errorRef: React.RefObject<HTMLDivElement | null>;
  links?: Array<{ id: string; message: string }>;
}) {
  if (errors.length === 0 && (!links || links.length === 0)) return null;
  return (
    <div
      ref={errorRef}
      tabIndex={-1}
      role="alert"
      className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 outline-none focus-visible:ring-2 focus-visible:ring-red-400"
    >
      <p className="font-semibold">There is a problem</p>
      <ul className="mt-1 list-disc pl-5">
        {errors.map((message) => (
          <li key={message}>{message}</li>
        ))}
        {(links ?? []).map((link) => (
          <li key={link.id}>
            <a className="underline" href={`#${link.id}`}>
              {link.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Intro({
  token,
  view,
  starting,
  errors,
  errorRef,
  onStart,
}: {
  token: string;
  view: MetPublicView;
  starting: boolean;
  errors: string[];
  errorRef: React.RefObject<HTMLDivElement | null>;
  onStart: () => void;
}) {
  const resuming = view.state === "IN_PROGRESS";
  const [consent, setConsent] = useState(false);
  const [cameraReady, setCameraReady] = useState(!view.cameraRequired);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const prestartStreamRef = useRef<MediaStream | null>(null);
  const reportCamera = (eventType: "CAMERA_GRANTED" | "CAMERA_DENIED" | "CAMERA_DISCONNECTED") => {
    void recordMetMonitoringEventAction(token, eventType);
  };

  useEffect(() => {
    return () => {
      const stream = prestartStreamRef.current;
      prestartStreamRef.current = null;
      // Stop without emitting CAMERA_DISCONNECTED — lobby teardown is expected before in-attempt monitoring starts.
      stream?.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
    };
  }, []);

  const enableCamera = async () => {
    if (!consent) {
      setCameraError("Confirm monitoring consent before the camera check.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      prestartStreamRef.current = stream;
      const noteDisconnect = () => {
        if (prestartStreamRef.current !== stream) return;
        setCameraReady(false);
        reportCamera("CAMERA_DISCONNECTED");
      };
      stream.addEventListener("inactive", noteDisconnect);
      for (const track of stream.getTracks()) {
        track.addEventListener("ended", noteDisconnect);
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraReady(true);
      setCameraError(null);
      reportCamera("CAMERA_GRANTED");
    } catch {
      setCameraReady(false);
      setCameraError("Camera permission was denied. This assessment cannot start without a camera.");
      reportCamera("CAMERA_DENIED");
    }
  };

  return (
    <section aria-labelledby="met-title">
      <h1 id="met-title" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
        {view.title}
      </h1>
      {view.description ? (
        <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{view.description}</p>
      ) : null}

      <dl className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border p-4">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">Duration</dt>
          <dd className="mt-1 text-lg font-semibold">{view.durationMinutes} min</dd>
        </div>
        <div className="rounded-lg border p-4">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">Questions</dt>
          <dd className="mt-1 text-lg font-semibold">{view.questionCount}</dd>
        </div>
        <div className="rounded-lg border p-4">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">Results</dt>
          <dd className="mt-1 text-sm font-semibold">Not shown here</dd>
        </div>
      </dl>

      <div className="mt-6 rounded-lg border p-4">
        <h2 className="text-base font-semibold">Instructions</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            The timer starts when you press <strong>{resuming ? "Resume" : "Start"}</strong> and is
            controlled by our server. Closing or refreshing the page does not pause it.
          </li>
          <li>Your answers are saved automatically as you go.</li>
          <li>The test is submitted automatically when time runs out.</li>
          <li>Some questions may have negative marking for wrong answers.</li>
          <li>Use a stable connection and do not share this link.</li>
          <li>Your marks are not shown after submission. Admissions will contact you about next steps.</li>
          {view.instructions ? <li className="whitespace-pre-line">{view.instructions}</li> : null}
        </ul>
      </div>

      {view.cameraRequired ? (
        <div className="mt-4 rounded-lg border p-4">
          <h2 className="text-base font-semibold">Camera check</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            This assessment may capture compressed still images for monitoring after you start.
            Video and audio are not recorded. Stills expire after 10 days.
            Capture interval: every {view.snapshotIntervalMinutes} minute
            {view.snapshotIntervalMinutes === 1 ? "" : "s"}.
          </p>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            I consent to camera monitoring stills during this attempt.
          </label>
          <div className="mt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => void enableCamera()}>
              Check camera
            </Button>
          </div>
          <video ref={videoRef} className="mt-3 max-h-40 rounded border" muted playsInline />
          {cameraError ? (
            <p className="mt-2 text-sm text-red-700" role="alert">
              {cameraError}
            </p>
          ) : null}
        </div>
      ) : null}

      <ErrorSummary errors={errors} errorRef={errorRef} />

      <div className="mt-6">
        <Button type="button" size="lg" disabled={starting || (view.cameraRequired && !cameraReady)} onClick={onStart}>
          {starting ? "Starting…" : resuming ? "Resume test" : "Start test"}
        </Button>
      </div>
    </section>
  );
}

function Done({ summary }: { summary: MetResultSummary }) {
  const pending = summary.status === "PENDING_REVIEW";
  return (
    <section className="mt-6 rounded-lg border p-6" aria-labelledby="met-done-title">
      <h1 id="met-done-title" className="text-2xl font-semibold">
        Test submitted
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">{summary.title}</p>
      {summary.autoSubmitted ? (
        <p className="mt-3 text-sm">
          Your attempt was submitted automatically because time ran out.
        </p>
      ) : null}
      <p className="mt-4 text-sm">
        <IssmPendingLabel pending={pending} label="Submitted successfully. Status: Under Review.">Submitted successfully. Status: Submitted Successfully.</IssmPendingLabel>
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Marks are not shown on this page. Our Admissions Team will contact you about the next steps.
      </p>
      <p className="mt-4 text-xs text-muted-foreground">
        You can close this page. Admissions will contact you about next steps.
      </p>
    </section>
  );
}

function Running({
  token,
  session,
  onDone,
  onUnavailable,
}: {
  token: string;
  session: MetRunnerSession;
  onDone: (summary: MetResultSummary) => void;
  onUnavailable: (reason: MetUnavailableReason, message: string) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string[]>>(session.answers);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [topErrors, setTopErrors] = useState<string[]>([]);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(() => session.durationMinutes * 60);
  const [announcement, setAnnouncement] = useState("");
  const initialIncidents = Number(session.tabSwitchIncidentCount ?? 0);
  const [incidentCount, setIncidentCount] = useState(initialIncidents);
  const [incidentAction, setIncidentAction] = useState<MetIncidentAction>(
    initialIncidents >= 2 ? "FINAL_WARNING" : initialIncidents === 1 ? "WARNING" : "LOGGED",
  );
  const monitoringVideoRef = useRef<HTMLVideoElement | null>(null);
  const monitoringStreamRef = useRef<MediaStream | null>(null);
  const monitoringActiveRef = useRef(true);

  const answersRef = useRef<Record<string, string[]>>(session.answers);
  const dirtyRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const fieldErrorsRef = useRef<Record<string, string>>({});
  const submittingRef = useRef(false);
  const clockOffsetRef = useRef(0);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const announcedRef = useRef<Set<number>>(new Set());
  const apiRef = useRef<{
    saveNow: (questionId: string) => Promise<void>;
    finalize: (auto: boolean) => Promise<void>;
  }>({ saveNow: async () => {}, finalize: async () => {} });

  useEffect(() => {
    clockOffsetRef.current = new Date(session.serverNow).getTime() - Date.now();
    setSecondsLeft(metSecondsRemaining(session.deadlineAt, clockOffsetRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setFieldError = (questionId: string, message: string | null) => {
    const next = { ...fieldErrorsRef.current };
    if (message) next[questionId] = message;
    else delete next[questionId];
    fieldErrorsRef.current = next;
    setFieldErrors(next);
  };

  const finalize = async (auto: boolean) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      monitoringActiveRef.current = false;
      setSubmitting(true);
      setConfirming(false);
      setTopErrors([]);

      for (const timer of timersRef.current.values()) clearTimeout(timer);
      timersRef.current.clear();

      // Flush pending autosaves (serialised) before submitting.
      const pending = Array.from(dirtyRef.current);
      for (const questionId of pending) {
        await apiRef.current.saveNow(questionId);
      }
      await queueRef.current;

      if (!auto) {
        const problems = Object.keys(fieldErrorsRef.current).length;
        if (problems > 0 || dirtyRef.current.size > 0) {
          submittingRef.current = false;
          setSubmitting(false);
          setTopErrors([
            problems > 0
              ? "Some answers are invalid. Fix them below and submit again."
              : "Some answers could not be saved. Check your connection and try again.",
          ]);
          return;
        }
      }

      let lastMessage = "Unable to submit. Please try again.";
      const attempts = auto ? 4 : 1;
      for (let i = 0; i < attempts; i += 1) {
        const response = await submitMetAttemptAction(token, auto);
        if (response.ok) {
          if (response.state === "COMPLETED") onDone(response.summary);
          else onUnavailable(response.reason, response.message);
          return;
        }
        lastMessage = response.message;
        if (response.code === "NOT_FOUND" || response.code === "VALIDATION_ERROR") break;
        if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
      }
      submittingRef.current = false;
      setSubmitting(false);
      setTopErrors([lastMessage]);
  };

  const saveNowImpl = async (questionId: string) => {
    if (!dirtyRef.current.has(questionId)) return;
    dirtyRef.current.delete(questionId);
    setSaveState("saving");
    const value = answersRef.current[questionId] ?? [];
    const response = await saveMetAnswerAction(token, questionId, value);
    if (!response.ok) {
      if (response.code === "VALIDATION_ERROR") {
        setFieldError(questionId, response.message);
        setSaveState("error");
      } else if (response.code === "NOT_FOUND") {
        onUnavailable("EXPIRED", "This test link is no longer valid.");
      } else {
        dirtyRef.current.add(questionId);
        setSaveState("error");
      }
      return;
    }
    if (response.expired) {
      setSaveState("idle");
      void apiRef.current.finalize(true);
      return;
    }
    setFieldError(questionId, null);
    setSaveState(dirtyRef.current.size > 0 ? "saving" : "saved");
  };
  const saveNow = (questionId: string) => {
    queueRef.current = queueRef.current.then(() => saveNowImpl(questionId));
    return queueRef.current;
  };

  // Always point at the latest handlers (timers/intervals call through this).
  useEffect(() => {
    apiRef.current = { saveNow, finalize };
  });

  const changeAnswer = (question: MetRunnerQuestion, value: string[]) => {
    answersRef.current = { ...answersRef.current, [question.id]: value };
    setAnswers(answersRef.current);
    dirtyRef.current.add(question.id);
    setSaveState("saving");
    const existing = timersRef.current.get(question.id);
    if (existing) clearTimeout(existing);
    const delay =
      question.question_type === "SHORT_TEXT" || question.question_type === "NUMBER"
        ? AUTOSAVE_TEXT_MS
        : AUTOSAVE_CHOICE_MS;
    timersRef.current.set(
      question.id,
      setTimeout(() => {
        timersRef.current.delete(question.id);
        void saveNow(question.id);
      }, delay),
    );
  };

  // Countdown driven by the server deadline (skew-corrected).
  useEffect(() => {
    const tick = () => {
      const remaining = metSecondsRemaining(session.deadlineAt, clockOffsetRef.current);
      setSecondsLeft(remaining);
      for (const mark of [300, 60]) {
        if (remaining <= mark && remaining > 0 && !announcedRef.current.has(mark)) {
          announcedRef.current.add(mark);
          setAnnouncement(`${mark / 60} minute${mark === 60 ? "" : "s"} remaining.`);
        }
      }
      if (remaining <= 0) {
        monitoringActiveRef.current = false;
        void apiRef.current.finalize(true);
      }
    };
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [session.deadlineAt]);

  // Periodic compressed stills after consent and start. No video or audio upload.
  useEffect(() => {
    if (!session.cameraRequired || session.deliveryMode === "HTML") return;
    monitoringActiveRef.current = true;
    let cancelled = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const captureStill = async (consentCaptured: boolean) => {
      if (!monitoringActiveRef.current || cancelled || submittingRef.current) return;
      const video = monitoringVideoRef.current;
      if (!video || video.videoWidth <= 0) return;
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(video.videoWidth, 960);
      canvas.height = Math.round((canvas.width / video.videoWidth) * video.videoHeight);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageBase64 = canvas.toDataURL("image/jpeg", 0.72);
      const result = await storeMetMonitoringSnapshotAction({
        token,
        imageBase64,
        contentType: "image/jpeg",
        consentCaptured,
      });
      if (!result.ok) {
        void recordMetMonitoringEventAction(token, "SNAPSHOT_UPLOAD_FAILED");
      }
    };

    const startMonitoring = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        monitoringStreamRef.current = stream;
        const noteDisconnect = () => {
          monitoringActiveRef.current = false;
          void recordMetMonitoringEventAction(token, "CAMERA_DISCONNECTED");
          if (intervalId) clearInterval(intervalId);
        };
        stream.addEventListener("inactive", noteDisconnect);
        for (const track of stream.getTracks()) {
          track.addEventListener("ended", noteDisconnect);
        }
        if (monitoringVideoRef.current) {
          monitoringVideoRef.current.srcObject = stream;
          await monitoringVideoRef.current.play().catch(() => undefined);
        }
        await captureStill(true);
        const ms = Math.max(1, session.snapshotIntervalMinutes) * 60_000;
        intervalId = setInterval(() => {
          void captureStill(false);
        }, ms);
      } catch {
        monitoringActiveRef.current = false;
        void recordMetMonitoringEventAction(token, "CAMERA_DENIED");
      }
    };

    void startMonitoring();
    return () => {
      cancelled = true;
      monitoringActiveRef.current = false;
      if (intervalId) clearInterval(intervalId);
      const stream = monitoringStreamRef.current;
      monitoringStreamRef.current = null;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [session.cameraRequired, session.deliveryMode, session.snapshotIntervalMinutes, token]);

  // Warn before leaving mid-attempt and enforce server-side 3-strike tab-switch policy.
  useEffect(() => {
    const send = (eventType: string) => {
      void recordMetMonitoringEventAction(token, eventType).then((res) => {
        if (!res.ok || !res.incident) return;
        const { action, incidentCount: serverCount } = res.incident;
        setIncidentCount(serverCount);
        if (action === "WARNING" || action === "FINAL_WARNING" || action === "AUTO_SUBMITTED") {
          setIncidentAction(action);
        }
        if (action === "AUTO_SUBMITTED" && !submittingRef.current) {
          submittingRef.current = true;
          monitoringActiveRef.current = false;
          onDone({
            title: session.title,
            status: "PENDING_REVIEW",
            score: null,
            maxScore: null,
            percentage: null,
            result: null,
            submittedAt: new Date().toISOString(),
            autoSubmitted: true,
          });
        }
      });
    };
    const onVisibility = () => {
      if (!session.monitorTabSwitch) return;
      send(document.visibilityState === "hidden" ? "TAB_HIDDEN" : "ATTEMPT_RESUMED");
    };
    const onBlur = () => {
      if (session.monitorTabSwitch) send("WINDOW_BLUR");
    };
    const onFullscreen = () => {
      if (session.monitorFullscreen && !document.fullscreenElement) send("FULLSCREEN_EXIT");
    };
    const onOffline = () => send("CONNECTION_LOST");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("offline", onOffline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("offline", onOffline);
    };
  }, [session.monitorFullscreen, session.monitorTabSwitch, token]);

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (submittingRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  useEffect(() => {
    if (topErrors.length > 0) errorRef.current?.focus();
  }, [topErrors]);

  const unanswered = session.questions.filter((q) => (answers[q.id] ?? []).length === 0).length;
  const errorLinks = Object.keys(fieldErrors)
    .filter((id) => session.questions.some((q) => q.id === id))
    .map((id) => ({
      id: `q-${id}`,
      message: `Question ${session.questions.findIndex((q) => q.id === id) + 1}: ${fieldErrors[id]}`,
    }));

  const low = secondsLeft <= 300;
  const incidentBanner = getMetIncidentBanner(incidentAction, incidentCount);

  return (
    <section aria-labelledby="met-running-title">
      <div className="sticky top-0 z-10 -mx-4 mt-2 border-b bg-background/95 px-4 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 id="met-running-title" className="text-lg font-semibold sm:text-xl">
            {session.title}
          </h1>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {saveState === "saving"
                ? "Saving…"
                : saveState === "saved"
                  ? "All answers saved"
                  : saveState === "error"
                    ? "Save problem — retrying on next change"
                    : ""}
            </span>
            <span
              role="timer"
              aria-label="Time remaining"
              className={`rounded-md border px-3 py-1 font-mono text-base font-semibold tabular-nums ${
                low ? "border-red-400 bg-red-50 text-red-800" : ""
              }`}
            >
              {formatMetCountdown(secondsLeft)}
            </span>
          </div>
        </div>
        <p className="sr-only" aria-live="assertive">
          {announcement}
        </p>
      </div>

      {incidentBanner ? (
        <div
          role="alert"
          className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
            incidentBanner.severity === "danger"
              ? "border-red-400 bg-red-50 text-red-900"
              : "border-amber-400 bg-amber-50 text-amber-900"
          }`}
        >
          <p className="font-semibold">{incidentBanner.title}</p>
          <p className="mt-1">{incidentBanner.body}</p>
        </div>
      ) : null}

      {session.cameraRequired ? (
        <video
          ref={monitoringVideoRef}
          className="sr-only"
          muted
          playsInline
          aria-hidden="true"
        />
      ) : null}

      <ErrorSummary errors={topErrors} errorRef={errorRef} links={errorLinks} />

      <form
        className="mt-6 space-y-6"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setConfirming(true);
        }}
      >
        {session.questions.map((question, index) => {
          const previousSection = index > 0 ? session.questions[index - 1].section_label : null;
          const showSection =
            Boolean(question.section_label) && question.section_label !== previousSection;
          return (
            <div key={question.id}>
              {showSection ? (
                <h2 className="mb-3 text-base font-semibold text-muted-foreground">
                  {question.section_label}
                </h2>
              ) : null}
              <QuestionField
                index={index}
                question={question}
                value={answers[question.id] ?? []}
                error={fieldErrors[question.id]}
                disabled={submitting}
                onChange={(value) => changeAnswer(question, value)}
              />
            </div>
          );
        })}

        {confirming ? (
          <div className="rounded-lg border p-4" role="alertdialog" aria-labelledby="confirm-title">
            <p id="confirm-title" className="font-semibold">
              Submit your test?
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {unanswered > 0
                ? `${unanswered} question${unanswered === 1 ? " is" : "s are"} unanswered. `
                : "All questions are answered. "}
              You cannot change answers after submitting.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" disabled={submitting} onClick={() => void finalize(false)}>
                {submitting ? "Submitting…" : "Confirm submit"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setConfirming(false)}
              >
                Keep working
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" disabled={submitting}>
              Submit test
            </Button>
            <span className="text-xs text-muted-foreground">
              {unanswered} of {session.questions.length} unanswered
            </span>
          </div>
        )}
      </form>
    </section>
  );
}

function QuestionField({
  index,
  question,
  value,
  error,
  disabled,
  onChange,
}: {
  index: number;
  question: MetRunnerQuestion;
  value: string[];
  error?: string;
  disabled: boolean;
  onChange: (value: string[]) => void;
}) {
  const baseId = `q-${question.id}`;
  const errorId = `${baseId}-error`;
  const marksLabel = `${question.marks} mark${question.marks === 1 ? "" : "s"}`;

  return (
    <fieldset
      id={baseId}
      tabIndex={-1}
      className="rounded-lg border p-4"
      aria-describedby={error ? errorId : undefined}
      disabled={disabled}
    >
      <legend className="px-1 text-sm font-semibold">
        Question {index + 1}{" "}
        <span className="font-normal text-muted-foreground">· {marksLabel}</span>
      </legend>
      <p className="whitespace-pre-line text-sm">{question.prompt}</p>

      <div className="mt-3 space-y-2">
        {question.question_type === "SINGLE_CHOICE"
          ? question.options.map((option, optionIndex) => {
              const id = `${baseId}-o${optionIndex}`;
              return (
                <div key={id} className="flex items-start gap-2">
                  <input
                    id={id}
                    type="radio"
                    name={baseId}
                    className="mt-1 h-4 w-4"
                    checked={value[0] === option}
                    onChange={() => onChange([option])}
                  />
                  <label htmlFor={id} className="text-sm">
                    {option}
                  </label>
                </div>
              );
            })
          : null}

        {question.question_type === "MULTIPLE_CHOICE" ? (
          <>
            <p className="text-xs text-muted-foreground">Select all that apply.</p>
            {question.options.map((option, optionIndex) => {
              const id = `${baseId}-o${optionIndex}`;
              const checked = value.includes(option);
              return (
                <div key={id} className="flex items-start gap-2">
                  <input
                    id={id}
                    type="checkbox"
                    className="mt-1 h-4 w-4"
                    checked={checked}
                    onChange={() =>
                      onChange(checked ? value.filter((v) => v !== option) : [...value, option])
                    }
                  />
                  <label htmlFor={id} className="text-sm">
                    {option}
                  </label>
                </div>
              );
            })}
          </>
        ) : null}

        {question.question_type === "NUMBER" ? (
          <div>
            <label htmlFor={`${baseId}-input`} className="block text-xs text-muted-foreground">
              Your answer (number)
            </label>
            <input
              id={`${baseId}-input`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              className="mt-1 h-10 w-full max-w-xs rounded-md border bg-background px-3 text-sm"
              value={value[0] ?? ""}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => onChange(event.target.value === "" ? [] : [event.target.value])}
            />
          </div>
        ) : null}

        {question.question_type === "SHORT_TEXT" ? (
          <div>
            <label htmlFor={`${baseId}-input`} className="block text-xs text-muted-foreground">
              Your answer
            </label>
            <textarea
              id={`${baseId}-input`}
              rows={4}
              maxLength={MET_ANSWER_MAX_LENGTH}
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={value[0] ?? ""}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => onChange(event.target.value === "" ? [] : [event.target.value])}
            />
          </div>
        ) : null}
      </div>

      {error ? (
        <p id={errorId} className="mt-2 text-sm font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
