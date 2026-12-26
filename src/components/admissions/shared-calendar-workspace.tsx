"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { IssmLoader } from "@/components/ux/issm-loader";
import { formatDisplayDate, formatDisplayTime } from "@/lib/datetime/display-format";
import {
  CALENDAR_SLOT_PRESETS,
  type CalendarEventItem,
  type CalendarViewMode,
} from "@/lib/admissions/shared-calendar";
import { loadSharedAdmissionsCalendarAction } from "@/server/actions/admissions-calendar";

const VIEW_TABS: Array<{ id: CalendarViewMode; label: string }> = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "faculty", label: "Faculty" },
  { id: "counsellor", label: "Counsellor" },
];

const KIND_BADGE: Record<string, string> = {
  MET: "bg-indigo-100 text-indigo-800 border-indigo-200",
  INTERVIEW: "bg-emerald-100 text-emerald-800 border-emerald-200",
  COUNSELLING: "bg-sky-100 text-sky-800 border-sky-200",
  FEE_DISCUSSION: "bg-amber-100 text-amber-800 border-amber-200",
  ACADEMIC_CLASS: "bg-purple-100 text-purple-800 border-purple-200",
  UNAVAILABLE: "bg-rose-100 text-rose-800 border-rose-200",
  BREAK: "bg-slate-100 text-slate-700 border-slate-200",
};

export function SharedCalendarWorkspace({
  initialView,
  initialRangeStartIso,
  initialRangeEndIso,
  initialBufferMinutes,
  initialEvents,
}: {
  initialView: CalendarViewMode;
  initialRangeStartIso: string;
  initialRangeEndIso: string;
  initialBufferMinutes: number;
  initialEvents: CalendarEventItem[];
}) {
  const [view, setView] = useState<CalendarViewMode>(initialView);
  const [events, setEvents] = useState<CalendarEventItem[]>(initialEvents);
  const [slotPreset, setSlotPreset] = useState<number>(CALENDAR_SLOT_PRESETS[0]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const switchView = (nextView: CalendarViewMode) => {
    setView(nextView);
    setError(null);
    startTransition(async () => {
      const res = await loadSharedAdmissionsCalendarAction({
        view: nextView,
        rangeStartIso: initialRangeStartIso,
        rangeEndIso: initialRangeEndIso,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setEvents(res.data.events);
    });
  };

  const filteredEvents = events.filter((e) => {
    if (view === "faculty") return e.kind === "INTERVIEW" || e.kind === "ACADEMIC_CLASS" || e.kind === "UNAVAILABLE";
    if (view === "counsellor") return e.kind === "COUNSELLING" || e.kind === "FEE_DISCUSSION" || e.kind === "UNAVAILABLE";
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          {VIEW_TABS.map((tab) => (
            <Button
              key={tab.id}
              type="button"
              size="sm"
              variant={view === tab.id ? "default" : "outline"}
              onClick={() => switchView(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Slot presets:</span>
          {CALENDAR_SLOT_PRESETS.map((mins) => (
            <Button
              key={mins}
              type="button"
              size="sm"
              variant={slotPreset === mins ? "secondary" : "ghost"}
              onClick={() => setSlotPreset(mins)}
            >
              {mins} min
            </Button>
          ))}
          <span className="rounded border px-2 py-1">
            Buffer: {initialBufferMinutes} min
          </span>
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {isPending ? (
        <IssmLoader variant="section" label="Loading shared calendar…" />
      ) : filteredEvents.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No scheduled appointments in this {view} view window.
        </div>
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {filteredEvents.map((event) => (
            <div key={`${event.kind}-${event.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex rounded border px-2 py-0.5 text-xs font-medium ${
                      KIND_BADGE[event.kind] ?? "bg-slate-100 text-slate-800"
                    }`}
                  >
                    {event.kind.replace("_", " ")}
                  </span>
                  <span className="font-medium text-sm">{event.title}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDisplayDate(event.startAt)} · {formatDisplayTime(event.startAt)} –{" "}
                  {formatDisplayTime(event.endAt)}
                  {event.applicationNumber ? ` · ${event.applicationNumber}` : ""}
                  {event.venue ? ` · ${event.venue}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">
                  {event.status
                    .replace(/[._-]+/g, " ")
                    .toLowerCase()
                    .replace(/\b\w/g, (letter) => letter.toUpperCase())}
                </span>
                {event.applicationId ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/admissions/applications/${event.applicationId}`}>
                      Open Application
                    </Link>
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
