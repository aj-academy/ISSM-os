"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  assignAcademicHouseMentorAction,
  type MappingActionResult,
} from "@/server/actions/academic-mapping";
import type { AcademicHouseRecord, CampusFacultyOption } from "@/types/academic-campus-setup";

function formatWhen(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDisplayDateTime(date);
}

export function MentorsPanel({
  houses,
  faculty,
  campusName,
}: {
  houses: AcademicHouseRecord[];
  faculty: CampusFacultyOption[];
  campusName: string;
}) {
  const router = useRouter();
  const [changing, setChanging] = useState<AcademicHouseRecord | null>(null);
  const [historyHouse, setHistoryHouse] = useState<AcademicHouseRecord | null>(null);

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-[var(--issm-muted)]">
        Mentors are Academics faculty on {campusName}. Changing a mentor closes the current row and
        starts a new one.
      </p>
      {houses.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">No houses on this campus yet.</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {houses.map((house) => (
            <article key={house.id} className="rounded-md border border-[var(--issm-line)] bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--issm-ink)]">{house.name}</h2>
                  <p className="text-[12px] text-[var(--issm-muted)]">{house.code}</p>
                </div>
                <Users className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden="true" />
              </div>
              <dl className="mt-3 space-y-1 text-[13px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--issm-muted)]">Current mentor</dt>
                  <dd>{house.mentor?.facultyName ?? "Unassigned"}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--issm-muted)]">Effective from</dt>
                  <dd>{formatWhen(house.mentor?.effectiveFrom ?? null)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--issm-muted)]">Status</dt>
                  <dd>{house.status === "ACTIVE" ? "Active" : "Inactive"}</dd>
                </div>
              </dl>
              <AcademicIconActions className="mt-3">
                <AcademicIconAction
                  label={`Edit mentor for ${house.name}`}
                  icon="edit"
                  data-action="EDIT"
                  data-record-id={house.id}
                  disabled={house.status !== "ACTIVE"}
                  onClick={() => setChanging(house)}
                />
                <AcademicIconAction
                  label={`View mentor history for ${house.name}`}
                  icon="history"
                  data-action="VIEW"
                  data-record-id={house.id}
                  onClick={() => setHistoryHouse(house)}
                />
              </AcademicIconActions>
            </article>
          ))}
        </div>
      )}

      {changing ? (
        <MentorChangeDialog
          house={changing}
          faculty={faculty}
          onClose={() => setChanging(null)}
          onSaved={() => {
            setChanging(null);
            router.refresh();
          }}
        />
      ) : null}
      {historyHouse ? (
        <AcademicDialog title={`${historyHouse.name} mentor history`} size="lg" onClose={() => setHistoryHouse(null)}>
          {historyHouse.mentorHistory.length === 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">No previous mentors. Closed rows appear here.</p>
          ) : (
            <ul className="space-y-2">
              {historyHouse.mentorHistory.map((row) => (
                <li key={row.assignmentId} className="rounded-md border border-[var(--issm-line)] px-3 py-2 text-[13px]">
                  <p className="font-medium text-[var(--issm-ink)]">{row.facultyName}</p>
                  <p className="text-[var(--issm-muted)]">
                    {formatWhen(row.effectiveFrom)} – {formatWhen(row.effectiveTo)} · Closed
                  </p>
                </li>
              ))}
            </ul>
          )}
        </AcademicDialog>
      ) : null}
    </div>
  );
}

function MentorChangeDialog({
  house,
  faculty,
  onClose,
  onSaved,
}: {
  house: AcademicHouseRecord;
  faculty: CampusFacultyOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useAcademicToast();
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => {
      const next = await assignAcademicHouseMentorAction(formData);
      if (next.ok) {
        toast.success("House mentor updated.");
        onSaved();
      } else {
        toast.error(academicFeedbackMessage(next.message, "Unable to change the mentor. Please try again."));
      }
      return next;
    },
    null,
  );

  return (
    <AcademicDialog
      title={`Change mentor · ${house.name}`}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" size="compact" form="mentor-form" disabled={pending || faculty.length === 0} loading={pending} loadingLabel="Saving...">
            Save mentor
          </Button>
        </>
      }
    >
      <form data-issm-confirm="save" id="mentor-form" action={formAction} className="space-y-3">
        <input type="hidden" name="houseId" value={house.id} />
        <p className="text-[13px] text-[var(--issm-muted)]">
          Campus {house.campusName}. The current assignment is closed and a new row is inserted.
        </p>
        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          Mentor
          <select
            name="facultyUserId"
            required
            defaultValue={house.mentor?.facultyUserId ?? ""}
            className="mt-1 h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"
          >
            <option value="">Select faculty</option>
            {faculty.map((person) => (
              <option key={person.userId} value={person.userId}>
                {person.fullName}
                {person.employeeId ? ` · ${person.employeeId}` : ""}
              </option>
            ))}
          </select>
        </label>
        {faculty.length === 0 ? (
          <p className="text-[13px] text-destructive">No Academics faculty are assigned to this campus.</p>
        ) : null}
        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          Reason
          <Input name="reason" className="mt-1 h-[34px] text-[13px]" placeholder="Optional" />
        </label>
        {result && !result.ok ? <p className="text-[13px] text-destructive">{result.message}</p> : null}
      </form>
    </AcademicDialog>
  );
}
