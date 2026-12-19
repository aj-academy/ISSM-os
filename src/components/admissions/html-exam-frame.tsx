"use client";

import { useEffect, useRef, useState } from "react";
import { isHtmlExamMessage } from "@/lib/admissions/html-assessment";
import { getMetIncidentBanner, type MetIncidentAction } from "@/lib/admissions/met-incidents";
import { metSecondsRemaining } from "@/lib/admissions/met-runner";
import {
  recordMetMonitoringEventAction,
  submitHtmlMetAttemptAction,
  submitMetAttemptAction,
} from "@/server/actions/admissions-met-runner";
import type { MetResultSummary, MetUnavailableReason } from "@/lib/admissions/met-runner";

export function HtmlExamFrame({
  token,
  title,
  htmlDocument,
  deadlineAt,
  serverNow,
  monitorTabSwitch,
  monitorFullscreen,
  initialIncidentCount = 0,
  onDone,
  onUnavailable,
}: {
  token: string;
  title: string;
  htmlDocument: string;
  deadlineAt: string;
  serverNow: string;
  monitorTabSwitch: boolean;
  monitorFullscreen: boolean;
  initialIncidentCount?: number;
  onDone: (summary: MetResultSummary) => void;
  onUnavailable: (reason: MetUnavailableReason, message: string) => void;
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [incidentCount, setIncidentCount] = useState(initialIncidentCount);
  const [incidentAction, setIncidentAction] = useState<MetIncidentAction>(
    initialIncidentCount >= 2 ? "FINAL_WARNING" : initialIncidentCount === 1 ? "WARNING" : "LOGGED",
  );
  const submittedRef = useRef(false);
  const offsetRef = useRef(0);

  useEffect(() => {
    offsetRef.current = new Date(serverNow).getTime() - Date.now();
  }, [serverNow]);

  useEffect(() => {
    const send = (eventType: string) => {
      void recordMetMonitoringEventAction(token, eventType).then((res) => {
        if (!res.ok || !res.incident) return;
        const { action, incidentCount: serverCount } = res.incident;
        setIncidentCount(serverCount);
        if (action === "WARNING" || action === "FINAL_WARNING" || action === "AUTO_SUBMITTED") {
          setIncidentAction(action);
        }
        if (action === "AUTO_SUBMITTED" && !submittedRef.current) {
          submittedRef.current = true;
          onDone({
            title,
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
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      if (event.origin !== "null") return;
      if (!isHtmlExamMessage(event.data) || submittedRef.current) return;
      submittedRef.current = true;
      void submitHtmlMetAttemptAction(token, event.data.payload).then((response) => {
        if (!response.ok) {
          submittedRef.current = false;
          setError(response.message);
          return;
        }
        if (response.state === "COMPLETED") onDone(response.summary);
        else onUnavailable(response.reason, response.message);
      });
    };
    const onVisibility = () => {
      if (!monitorTabSwitch) return;
      if (document.visibilityState === "hidden") send("TAB_HIDDEN");
      else send("ATTEMPT_RESUMED");
    };
    const onBlur = () => {
      if (monitorTabSwitch) send("WINDOW_BLUR");
    };
    const onFullscreen = () => {
      if (monitorFullscreen && !document.fullscreenElement) send("FULLSCREEN_EXIT");
    };
    const onOffline = () => send("CONNECTION_LOST");
    window.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("offline", onOffline);
    const timer = window.setInterval(() => {
      if (submittedRef.current) return;
      if (metSecondsRemaining(deadlineAt, offsetRef.current) > 0) return;
      submittedRef.current = true;
      void submitMetAttemptAction(token, true).then((response) => {
        if (!response.ok) {
          submittedRef.current = false;
          setError(response.message);
          return;
        }
        if (response.state === "COMPLETED") onDone(response.summary);
        else onUnavailable(response.reason, response.message);
      });
    }, 1000);
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(timer);
    };
  }, [deadlineAt, monitorFullscreen, monitorTabSwitch, onDone, onUnavailable, title, token]);

  const incidentBanner = getMetIncidentBanner(incidentAction, incidentCount);

  return (
    <section className="mt-4" aria-label={title}>
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        This assessment runs in an isolated frame. Its own timer is the one you see inside the test.
        The college still closes the attempt when the authorised window ends.
      </p>
      {incidentBanner ? (
        <div
          role="alert"
          className={`mt-3 rounded-lg border px-4 py-3 text-sm ${
            incidentBanner.severity === "danger"
              ? "border-red-400 bg-red-50 text-red-900"
              : "border-amber-400 bg-amber-50 text-amber-900"
          }`}
        >
          <p className="font-semibold">{incidentBanner.title}</p>
          <p className="mt-1">{incidentBanner.body}</p>
        </div>
      ) : null}
      {error ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      <iframe
        ref={frameRef}
        title={title}
        sandbox="allow-scripts"
        srcDoc={htmlDocument}
        className="mt-4 h-[70vh] w-full rounded-lg border bg-white"
      />
    </section>
  );
}
