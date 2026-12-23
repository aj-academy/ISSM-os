"use client";

import { formatDisplayDateTime } from "@/lib/datetime/display-format";



import { useMemo, useActionState, useState } from "react";

import { AcademicDialog } from "@/components/academic/academic-dialog";

import {

  AcademicIconAction,

  AcademicIconActions,

} from "@/components/academic/academic-icon-action";

import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";

import { HouseStudentsDialog } from "@/components/academic/house-students-dialog";

import { AdmissionsStatusBadge } from "@/components/admissions/ui";

import { IssmDataTable } from "@/components/datatable/issm-data-table";

import { Button } from "@/components/ui/button";

import { Input } from "@/components/ui/input";

import { ACADEMICS_DESK_PAGE_SIZES } from "@/lib/academics/desk-table";

import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";

import {

  assignAcademicHouseMentorAction,

  closeAcademicHouseMentorAction,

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

  openCreateSignal = 0,

}: {

  houses: AcademicHouseRecord[];

  faculty: CampusFacultyOption[];

  campusName: string;

  openCreateSignal?: number;

}) {

  const [changing, setChanging] = useState<AcademicHouseRecord | null>(null);

  const [endingHouse, setEndingHouse] = useState<AcademicHouseRecord | null>(null);

  const [historyHouse, setHistoryHouse] = useState<AcademicHouseRecord | null>(null);

  const [assigning, setAssigning] = useState(false);

  const [rosterHouse, setRosterHouse] = useState<AcademicHouseRecord | null>(null);

  const [syncedCreateSignal, setSyncedCreateSignal] = useState(openCreateSignal);

  if (openCreateSignal !== syncedCreateSignal) {

    setSyncedCreateSignal(openCreateSignal);

    if (openCreateSignal > 0) setAssigning(true);

  }



  const columns = useMemo<IssmDataTableColumn<AcademicHouseRecord>[]>(

    () => [

      { key: "house", label: "House", getValue: (row) => row.name },

      { key: "code", label: "Code", getValue: (row) => row.code },

      {

        key: "mentor",

        label: "Current mentor",

        getValue: (row) => row.mentor?.facultyName ?? "Unassigned",

      },

      {

        key: "effectiveFrom",

        label: "Effective from",

        getValue: (row) => formatWhen(row.mentor?.effectiveFrom ?? null),

      },

      { key: "status", label: "Status", getValue: (row) => row.status },

      {

        key: "actions",

        label: "Actions",

        sortable: false,

        getValue: () => "",

        className: "academic-col-actions whitespace-nowrap",

      },

    ],

    [],

  );



  return (

    <div className="space-y-3">

      <p className="text-[13px] text-[var(--issm-muted)]">

        Mentors are Academics faculty on {campusName}. Changing a mentor closes the current row and

        starts a new one.

      </p>



      <IssmDataTable

        tableId="academics-setup-mentors"

        className="lead-desk-datatable"

        mode="client"

        columnSort={false}

        rows={houses}

        columns={columns}

        getRowKey={(row) => row.id}

        searchPlaceholder="Search house or mentor"

        pageSizeOptions={ACADEMICS_DESK_PAGE_SIZES}

        defaultPageSize={50}

        emptyMessage="No houses on this campus yet. Create a house first, then use Assign Mentor."

        noMatchMessage="No houses match this search."

        renderRow={(house) => (

          <>

            <td className="text-[13px] font-medium text-[var(--issm-ink)]">{house.name}</td>

            <td className="text-[13px]">{house.code}</td>

            <td className="text-[13px]">{house.mentor?.facultyName ?? "Unassigned"}</td>

            <td className="text-[13px]">{formatWhen(house.mentor?.effectiveFrom ?? null)}</td>

            <td>

              <AdmissionsStatusBadge

                label={house.status === "ACTIVE" ? "Active" : "Inactive"}

                tone={house.status === "ACTIVE" ? "success" : "neutral"}

              />

            </td>

            <td className="academic-col-actions">

              <AcademicIconActions>

                <AcademicIconAction

                  label={`Edit mentor for ${house.name}`}

                  icon="edit"

                  data-action="EDIT"

                  data-record-id={house.id}

                  disabled={house.status !== "ACTIVE"}

                  onClick={() => setChanging(house)}

                />

                {house.mentor?.assignmentId ? (

                  <AcademicIconAction

                    label={`End mentorship for ${house.name}`}

                    icon="disable"

                    data-action="END_MENTOR"

                    data-record-id={house.id}

                    onClick={() => setEndingHouse(house)}

                  />

                ) : null}

                <AcademicIconAction

                  label={`View mentor history for ${house.name}`}

                  icon="history"

                  data-action="VIEW"

                  data-record-id={house.id}

                  onClick={() => setHistoryHouse(house)}

                />

                <AcademicIconAction

                  label={`Students mentored via ${house.name}`}

                  icon="enable"

                  data-action="STUDENTS"

                  data-record-id={house.id}

                  onClick={() => setRosterHouse(house)}

                />

              </AcademicIconActions>

            </td>

          </>

        )}

      />



      {rosterHouse ? (

        <HouseStudentsDialog

          houseId={rosterHouse.id}

          houseName={rosterHouse.name}

          campusName={campusName}

          allowAllocate={false}

          onClose={() => setRosterHouse(null)}

        />

      ) : null}

      {assigning ? (

        houses.filter((house) => house.status === "ACTIVE").length === 0 ? (

          <AcademicDialog title="Assign Mentor" size="sm" onClose={() => setAssigning(false)}>

            <p className="text-[13px] text-[var(--issm-ink)]">

              {houses.length === 0

                ? "Create a house first before assigning a mentor."

                : "Activate at least one house before assigning a mentor."}

            </p>

            <div className="mt-3 flex justify-end">

              <Button type="button" size="compact" onClick={() => setAssigning(false)}>

                Close

              </Button>

            </div>

          </AcademicDialog>

        ) : (

          <MentorAssignDialog

            houses={houses.filter((house) => house.status === "ACTIVE")}

            faculty={faculty}

            onClose={() => setAssigning(false)}

            onSaved={() => {

              setAssigning(false);

            }}

          />

        )

      ) : null}

      {changing ? (

        <MentorChangeDialog

          house={changing}

          faculty={faculty}

          onClose={() => setChanging(null)}

          onSaved={() => {

            setChanging(null);

            // Mentor assign action already revalidatePath.

          }}

        />

      ) : null}

      {endingHouse && endingHouse.mentor ? (

        <MentorEndDialog

          house={endingHouse}

          onClose={() => setEndingHouse(null)}

          onEnded={() => setEndingHouse(null)}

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



function MentorAssignDialog({

  houses,

  faculty,

  onClose,

  onSaved,

}: {

  houses: AcademicHouseRecord[];

  faculty: CampusFacultyOption[];

  onClose: () => void;

  onSaved: () => void;

}) {

  const toast = useAcademicToast();

  const defaultHouseId = houses.find((house) => !house.mentor)?.id ?? houses[0]?.id ?? "";

  const [result, formAction, pending] = useActionState(

    async (_prev: MappingActionResult | null, formData: FormData) => {

      const next = await assignAcademicHouseMentorAction(formData);

      if (next.ok) {

        toast.success("House mentor assigned.");

        onSaved();

      } else {

        toast.error(academicFeedbackMessage(next.message, "Unable to assign the mentor. Please try again."));

      }

      return next;

    },

    null,

  );



  return (

    <AcademicDialog

      title="Assign Mentor"

      size="xl"

      onClose={onClose}

      footer={

        <>

          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>

            Cancel

          </Button>

          <Button

            type="submit"

            size="compact"

            form="mentor-assign-form"

            disabled={pending || faculty.length === 0 || houses.length === 0}

            loading={pending}

            loadingLabel="Saving..."

          >

            Assign mentor

          </Button>

        </>

      }

    >

      <form data-issm-confirm="save" id="mentor-assign-form" action={formAction} className="space-y-3">

        <p className="text-[13px] text-[var(--issm-muted)]">

          Mentors are existing Academics faculty on this campus. Assigning closes any active mentor row

          for the selected house and starts a new one.

        </p>

        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">

          House

          <select

            name="houseId"

            required

            defaultValue={defaultHouseId}

            className="mt-1 h-[34px] w-full rounded-md border border-input bg-background px-3 text-[13px]"

          >

            {houses.map((house) => (

              <option key={house.id} value={house.id}>

                {house.name}

                {house.code ? ` · ${house.code}` : ""}

                {house.mentor ? ` (current: ${house.mentor.facultyName})` : " (unassigned)"}

              </option>

            ))}

          </select>

        </label>

        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">

          Mentor

          <select

            name="facultyUserId"

            required

            defaultValue=""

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

function MentorEndDialog({

  house,

  onClose,

  onEnded,

}: {

  house: AcademicHouseRecord;

  onClose: () => void;

  onEnded: () => void;

}) {

  const toast = useAcademicToast();

  const [result, formAction, pending] = useActionState(

    async (_prev: MappingActionResult | null, formData: FormData) => {

      const next = await closeAcademicHouseMentorAction(formData);

      if (next.ok) {

        toast.success("Mentorship assignment ended. Faculty profile remains active.");

        onEnded();

      } else {

        toast.error(

          academicFeedbackMessage(next.message, "Unable to end mentorship. Please try again."),

        );

      }

      return next;

    },

    null,

  );

  return (

    <AcademicDialog

      title={`End mentorship · ${house.name}`}

      size="sm"

      onClose={onClose}

      footer={

        <>

          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>

            Cancel

          </Button>

          <Button

            type="submit"

            size="compact"

            form="mentor-end-form"

            disabled={pending}

            loading={pending}

            loadingLabel="Ending..."

            className="border-amber-300 bg-amber-600 text-white hover:bg-amber-700"

          >

            End Mentorship

          </Button>

        </>

      }

    >

      <form id="mentor-end-form" action={formAction} className="space-y-3">

        <input type="hidden" name="assignmentId" value={house.mentor?.assignmentId ?? ""} />

        <input type="hidden" name="campusId" value={house.campusId} />

        <p className="text-[13px] text-[var(--issm-ink)]">

          End the mentorship assignment for{" "}

          <span className="font-medium">{house.mentor?.facultyName ?? "this mentor"}</span> on{" "}

          <span className="font-medium">{house.name}</span> ({house.campusName}).

        </p>

        <p className="text-[12px] text-[var(--issm-muted)]">

          The faculty profile, login account, and all other teaching or class teacher assignments

          remain active. History is preserved.

        </p>

        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">

          Reason

          <Input

            name="reason"

            className="mt-1 h-[34px] text-[13px]"

            placeholder="Optional reason for ending mentorship"

          />

        </label>

        {result && !result.ok ? <p className="text-[13px] text-destructive">{result.message}</p> : null}

      </form>

    </AcademicDialog>

  );

}


