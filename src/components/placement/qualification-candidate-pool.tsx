"use client";

import { useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { PlacementModal, PlacementModalFooter } from "@/components/placement/placement-modal";
import { PlacementFeedback } from "@/components/placement/placement-ui";
import {
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
  PlacementTable,
} from "@/components/placement/placement-table";
import { Button } from "@/components/ui/button";
import {
  PLACEMENT_CAMPUSES,
  PLACEMENT_SECTIONS,
  PLACEMENT_SPECIALIZATIONS,
  PLACEMENT_YEARS,
  type PlacementCampus,
  type PlacementSection,
  type PlacementSpecialization,
  type PlacementYear,
  emptyQualificationFilter,
  matchesQualificationFilter,
  placementCampusLabel,
  placementDisplayValue,
  type ConsolidatedStudent,
  type QualificationFilter,
} from "@/lib/placement/student-dataset";
import {
  mergeCandidateStudents,
  qualificationCriteriaSummary,
  selectQualificationCandidates,
} from "@/lib/placement/qualification-pool";
import {
  includePlacementCandidateAction,
  updatePlacementDriveAudienceAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import { useActionState } from "react";
import {
  type PlacementApplicationAudience,
  type PlacementDriveStatus,
} from "@/types/placement";

const fieldClass = "h-9 w-full rounded-md border border-[var(--issm-border)] bg-white px-3 text-sm";

export function QualificationCandidatePool({
  drive,
  dataset,
  configured,
  loadError,
}: {
  drive: Record<string, unknown>;
  dataset: ConsolidatedStudent[];
  configured: boolean;
  loadError?: string;
}) {
  const driveId = String(drive.id);
  const status = String(drive.status) as PlacementDriveStatus;
  const readOnly = status !== "DRAFT";
  const audience = (drive.application_audience === "OPEN" ? "OPEN" : "RESTRICTED") as PlacementApplicationAudience;
  const audienceLocked = status === "COMPLETED" || status === "CANCELLED";
  const [criteriaOpen, setCriteriaOpen] = useState(false);
  const [draft, setDraft] = useState<QualificationFilter>(emptyQualificationFilter());
  const [applied, setApplied] = useState<QualificationFilter | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [manualQuery, setManualQuery] = useState("");
  const [manualFilter, setManualFilter] = useState<QualificationFilter>(emptyQualificationFilter());
  const [moreFilters, setMoreFilters] = useState(false);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [manualStudents, setManualStudents] = useState<ConsolidatedStudent[]>([]);
  const [manualNotice, setManualNotice] = useState<string | null>(null);
  const [manualOk, setManualOk] = useState(true);
  const [adding, setAdding] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const addingLock = useRef(false);
  const [search, setSearch] = useState("");
  const [audienceResult, audienceAction, audiencePending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) => updatePlacementDriveAudienceAction(formData),
    null,
  );
  const generated = useMemo(
    () => (applied ? selectQualificationCandidates(dataset, applied) : []),
    [applied, dataset],
  );
  const poolStudents = useMemo(
    () => mergeCandidateStudents(generated, manualStudents),
    [generated, manualStudents],
  );
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return poolStudents;
    return poolStudents.filter((student) => student.name.toLowerCase().includes(term));
  }, [poolStudents, search]);
  const addedIds = useMemo(() => new Set(poolStudents.map((student) => student.studentId)), [poolStudents]);
  const manualHits = useMemo(
    () => dataset.filter((student) => matchesQualificationFilter(student, { ...manualFilter, name: manualQuery })),
    [dataset, manualFilter, manualQuery],
  );
  const detailStudent = dataset.find((student) => student.studentId === detailId) ?? null;
  const summary = applied ? qualificationCriteriaSummary(applied) : "";

  function applyCriteria() {
    setApplied({ ...draft, name: "" });
    setCriteriaOpen(false);
    setSearch("");
  }

  function selectVisible() {
    const ids = manualHits.filter((student) => !addedIds.has(student.studentId)).map((student) => student.studentId);
    setPickedIds((current) => [...new Set([...current, ...ids])]);
  }

  async function addManualStudents() {
    if (addingLock.current) return;
    const chosen = dataset.filter((student) => pickedIds.includes(student.studentId) && !addedIds.has(student.studentId));
    if (chosen.length === 0) return;
    addingLock.current = true;
    setAdding(true);
    setManualNotice(null);
    const added: ConsolidatedStudent[] = [];
    let blocked: string | null = null;
    for (const student of chosen) {
      const body = new FormData();
      body.set("driveId", driveId);
      body.append("studentId", student.studentId);
      const result = await includePlacementCandidateAction(body);
      if (result.ok || /already in the candidate pool/i.test(result.message)) {
        added.push(student);
        continue;
      }
      blocked = result.message;
    }
    if (added.length > 0) {
      setManualStudents((current) => mergeCandidateStudents(current, added));
    }
    addingLock.current = false;
    setAdding(false);
    setPickedIds([]);
    setSelecting(false);
    setDetailId(null);
    setManualOk(!blocked);
    setManualNotice(
      blocked ?? (added.length === 1 ? "1 student added" : `${added.length} students added`),
    );
  }

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-[var(--issm-muted)]">{loadError}</p> : null}
      <section className="grid gap-3 lg:grid-cols-3">
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <p className="text-sm font-medium text-[var(--issm-navy)]">Qualification Based</p>
          {applied ? (
            <p className="mt-1 text-sm text-[var(--issm-navy)]">{summary || "All students"}</p>
          ) : (
            <p className="mt-1 text-sm text-[var(--issm-muted)]">Not configured</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDraft(applied ?? emptyQualificationFilter());
                setCriteriaOpen(true);
              }}
            >
              {applied ? "Edit Criteria" : "Set Criteria"}
            </Button>
            {applied ? (
              <Button
                type="button"
                onClick={() => setApplied((current) => (current ? { ...current, name: "" } : current))}
              >
                Update Candidate Pool
              </Button>
            ) : null}
          </div>
        </div>
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <p className="text-sm font-medium text-[var(--issm-navy)]">Manual Selection</p>
          <p className="mt-1 text-sm text-[var(--issm-muted)]">
            {manualStudents.length > 0 ? `${manualStudents.length} selected` : "Not selected"}
          </p>
          {readOnly ? null : (
            <Button type="button" className="mt-3" variant="outline" onClick={() => setSelecting(true)}>
              Select Students
            </Button>
          )}
        </div>
        <div className="rounded-md border border-[var(--issm-line)] bg-white p-4">
          <p className="text-sm font-medium text-[var(--issm-navy)]">Open to Students</p>
          <p className="mt-1 text-sm text-[var(--issm-muted)]">{audience === "OPEN" ? "On" : "Off"}</p>
          {audienceLocked ? null : (
            <form action={audienceAction} className="mt-3">
              <input type="hidden" name="id" value={driveId} />
              <input type="hidden" name="applicationAudience" value={audience === "OPEN" ? "RESTRICTED" : "OPEN"} />
              <Button type="submit" variant="outline" disabled={!configured || audiencePending}>
                {audiencePending ? "Saving..." : audience === "OPEN" ? "Turn Off" : "Turn On"}
              </Button>
            </form>
          )}
          {audienceResult ? (
            <div className="mt-2">
              <PlacementFeedback ok={audienceResult.ok} message={audienceResult.message} />
            </div>
          ) : null}
        </div>
      </section>

      {manualNotice ? <PlacementFeedback ok={manualOk} message={manualNotice} /> : null}

      {applied || manualStudents.length > 0 ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Candidate Pool</h2>
            <p className="text-sm text-[var(--issm-muted)]">{poolStudents.length} students</p>
          </div>
          <label className="relative block max-w-sm">
            <span className="sr-only">Search students</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]" />
            <input
              className={`${fieldClass} pl-9`}
              placeholder="Search students..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {applied && generated.length === 0 && manualStudents.length === 0 ? (
            <div className="space-y-3 rounded-md border border-[var(--issm-line)] bg-white p-4">
              <p className="text-sm">No students match these criteria.</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDraft(applied);
                  setCriteriaOpen(true);
                }}
              >
                Edit Criteria
              </Button>
            </div>
          ) : (
            <PlacementTable>
              <thead>
                <tr className={PLACEMENT_TR_HEAD}>
                  {["Name", "Campus", "Year", "Specialization", "Section"].map((label) => (
                    <th key={label} className={PLACEMENT_TH}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((student) => (
                  <tr key={student.studentId} className={PLACEMENT_TR_BODY}>
                    <td className={PLACEMENT_TD}>{student.name}</td>
                    <td className={PLACEMENT_TD}>{placementCampusLabel(student.campus)}</td>
                    <td className={PLACEMENT_TD}>{placementDisplayValue(student.year)}</td>
                    <td className={PLACEMENT_TD}>{placementDisplayValue(student.specialization)}</td>
                    <td className={PLACEMENT_TD}>{placementDisplayValue(student.section)}</td>
                  </tr>
                ))}
              </tbody>
            </PlacementTable>
          )}
        </section>
      ) : null}

      {selecting ? (
        <PlacementModal title="Select Students" size="xl" contained onClose={() => setSelecting(false)}>
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--issm-muted)]">
              <p>{studentCount(manualHits.length)}</p>
              <p>{pickedIds.length} selected</p>
            </div>
            <label className="relative block">
              <span className="sr-only">Search students</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]" />
              <input
                className={`${fieldClass} pl-9`}
                placeholder="Search students..."
                value={manualQuery}
                onChange={(event) => setManualQuery(event.target.value)}
              />
            </label>
            <div className="grid gap-2 sm:grid-cols-4">
              <SelectField
                label="Campus"
                value={manualFilter.campusNotSet ? "NOT_SET" : (manualFilter.campuses[0] ?? "")}
                options={[...PLACEMENT_CAMPUSES, "Not Set"]}
                optionValue={(option) => (option === "Not Set" ? "NOT_SET" : option)}
                onChange={(chosen) =>
                  setManualFilter((current) => ({
                    ...current,
                    campuses: chosen === "ALU" || chosen === "MUST" ? [chosen] : [],
                    campusNotSet: chosen === "NOT_SET",
                  }))
                }
              />
              <SelectField
                label="Year"
                value={manualFilter.years[0] ?? ""}
                options={PLACEMENT_YEARS}
                onChange={(chosen) =>
                  setManualFilter((current) => ({
                    ...current,
                    years: PLACEMENT_YEARS.includes(chosen as PlacementYear) ? [chosen as PlacementYear] : [],
                  }))
                }
              />
              <SelectField
                label="Specialization"
                value={manualFilter.specializations[0] ?? ""}
                options={PLACEMENT_SPECIALIZATIONS}
                onChange={(chosen) =>
                  setManualFilter((current) => ({
                    ...current,
                    specializations: PLACEMENT_SPECIALIZATIONS.includes(chosen as PlacementSpecialization)
                      ? [chosen as PlacementSpecialization]
                      : [],
                  }))
                }
              />
              <SelectField
                label="Section"
                value={manualFilter.sections[0] ?? ""}
                options={PLACEMENT_SECTIONS}
                onChange={(chosen) =>
                  setManualFilter((current) => ({
                    ...current,
                    sections: PLACEMENT_SECTIONS.includes(chosen as PlacementSection) ? [chosen as PlacementSection] : [],
                  }))
                }
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setMoreFilters((open) => !open)}>
                More Filters
              </Button>
              <Button type="button" variant="outline" onClick={selectVisible}>
                Select All Visible
              </Button>
              {pickedIds.length > 0 ? (
                <Button type="button" variant="outline" onClick={() => setPickedIds([])}>
                  Clear Selection
                </Button>
              ) : null}
            </div>
            {moreFilters ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <MinimumField label="10th Percentage" value={manualFilter.tenthPercentage} onChange={(next) => setManualFilter((current) => ({ ...current, tenthPercentage: next }))} />
                <MinimumField label="12th Percentage" value={manualFilter.twelfthPercentage} onChange={(next) => setManualFilter((current) => ({ ...current, twelfthPercentage: next }))} />
                <TextField label="UG Degree" value={manualFilter.ugDegree} onChange={(next) => setManualFilter((current) => ({ ...current, ugDegree: next }))} />
                <TextField label="UG College" value={manualFilter.ugCollege} onChange={(next) => setManualFilter((current) => ({ ...current, ugCollege: next }))} />
                <MinimumField label="UG CGPA" value={manualFilter.ugCgpa} onChange={(next) => setManualFilter((current) => ({ ...current, ugCgpa: next }))} />
                <MinimumField label="UG Percentage" value={manualFilter.ugPercentage} onChange={(next) => setManualFilter((current) => ({ ...current, ugPercentage: next }))} />
                <MinimumField label="MBA Semester 1" value={manualFilter.mbaSemester1} onChange={(next) => setManualFilter((current) => ({ ...current, mbaSemester1: next }))} />
                <MinimumField label="MBA Semester 2" value={manualFilter.mbaSemester2} onChange={(next) => setManualFilter((current) => ({ ...current, mbaSemester2: next }))} />
                <MinimumField label="MBA Semester 3" value={manualFilter.mbaSemester3} onChange={(next) => setManualFilter((current) => ({ ...current, mbaSemester3: next }))} />
                <MinimumField label="MBA Semester 4" value={manualFilter.mbaSemester4} onChange={(next) => setManualFilter((current) => ({ ...current, mbaSemester4: next }))} />
              </div>
            ) : null}
            <div className="min-h-0 flex-1 overflow-y-auto">
              {detailStudent ? (
                <StudentDetails student={detailStudent} onBack={() => setDetailId(null)} />
              ) : manualHits.length === 0 ? (
                <p className="text-sm">No students match these filters.</p>
              ) : (
                <PlacementTable>
                  <thead>
                    <tr className={PLACEMENT_TR_HEAD}>
                      <th className={PLACEMENT_TH}>
                        <span className="sr-only">Select</span>
                      </th>
                      {["Name", "Campus", "Year", "Specialization", "Section", "Status", "Details"].map((label) => (
                        <th key={label} className={PLACEMENT_TH}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {manualHits.map((student) => {
                      const added = addedIds.has(student.studentId);
                      return (
                        <tr key={student.studentId} className={PLACEMENT_TR_BODY}>
                          <td className={PLACEMENT_TD}>
                            <input
                              type="checkbox"
                              checked={added || pickedIds.includes(student.studentId)}
                              disabled={added}
                              aria-label={added ? `Added ${student.name}` : `Select ${student.name}`}
                              onChange={(event) =>
                                setPickedIds((current) =>
                                  event.target.checked
                                    ? [...current, student.studentId]
                                    : current.filter((id) => id !== student.studentId),
                                )
                              }
                            />
                          </td>
                          <td className={PLACEMENT_TD}>{student.name}</td>
                          <td className={PLACEMENT_TD}>{placementCampusLabel(student.campus)}</td>
                          <td className={PLACEMENT_TD}>{placementDisplayValue(student.year)}</td>
                          <td className={PLACEMENT_TD}>{placementDisplayValue(student.specialization)}</td>
                          <td className={PLACEMENT_TD}>{placementDisplayValue(student.section)}</td>
                          <td className={PLACEMENT_TD}>{added ? "Added" : ""}</td>
                          <td className={PLACEMENT_TD}>
                            <Button type="button" variant="outline" onClick={() => setDetailId(student.studentId)}>
                              Details
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </PlacementTable>
              )}
            </div>
            <PlacementModalFooter className="shrink-0 border-t border-[var(--issm-line)] pt-3">
              <Button type="button" variant="outline" onClick={() => setSelecting(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={adding || pickedIds.length === 0} onClick={() => void addManualStudents()}>
                {adding ? "Adding..." : "Add to Candidate Pool"}
              </Button>
            </PlacementModalFooter>
          </div>
        </PlacementModal>
      ) : null}

      {criteriaOpen ? (
        <PlacementModal title="Set Criteria" size="lg" onClose={() => setCriteriaOpen(false)}>
          <CriteriaFields value={draft} onChange={setDraft} />
          <PlacementModalFooter>
            <Button type="button" variant="outline" onClick={() => setCriteriaOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={applyCriteria}>
              {applied ? "Update Candidate Pool" : "Generate Candidate Pool"}
            </Button>
          </PlacementModalFooter>
        </PlacementModal>
      ) : null}
    </div>
  );
}

function CriteriaFields({
  value,
  onChange,
}: {
  value: QualificationFilter;
  onChange: (next: QualificationFilter) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <SelectField
        label="Campus"
        value={value.campuses[0] ?? ""}
        options={PLACEMENT_CAMPUSES}
        onChange={(chosen) =>
          onChange({
            ...value,
            campuses: PLACEMENT_CAMPUSES.includes(chosen as PlacementCampus) ? [chosen as PlacementCampus] : [],
            campusNotSet: false,
            name: "",
          })
        }
      />
      <SelectField
        label="Year"
        value={value.years[0] ?? ""}
        options={PLACEMENT_YEARS}
        onChange={(chosen) =>
          onChange({
            ...value,
            years: PLACEMENT_YEARS.includes(chosen as PlacementYear) ? [chosen as PlacementYear] : [],
            name: "",
          })
        }
      />
      <SelectField
        label="Specialization"
        value={value.specializations[0] ?? ""}
        options={PLACEMENT_SPECIALIZATIONS}
        onChange={(chosen) =>
          onChange({
            ...value,
            specializations: PLACEMENT_SPECIALIZATIONS.includes(chosen as PlacementSpecialization)
              ? [chosen as PlacementSpecialization]
              : [],
            name: "",
          })
        }
      />
      <SelectField
        label="Section"
        value={value.sections[0] ?? ""}
        options={PLACEMENT_SECTIONS}
        onChange={(chosen) =>
          onChange({
            ...value,
            sections: PLACEMENT_SECTIONS.includes(chosen as PlacementSection) ? [chosen as PlacementSection] : [],
            name: "",
          })
        }
      />
      <MinimumField label="10th Percentage" value={value.tenthPercentage} onChange={(next) => onChange({ ...value, tenthPercentage: next, name: "" })} />
      <MinimumField label="12th Percentage" value={value.twelfthPercentage} onChange={(next) => onChange({ ...value, twelfthPercentage: next, name: "" })} />
      <TextField label="UG Degree" value={value.ugDegree} onChange={(next) => onChange({ ...value, ugDegree: next, name: "" })} />
      <TextField label="UG College" value={value.ugCollege} onChange={(next) => onChange({ ...value, ugCollege: next, name: "" })} />
      <MinimumField label="UG CGPA" value={value.ugCgpa} onChange={(next) => onChange({ ...value, ugCgpa: next, name: "" })} />
      <MinimumField label="UG Percentage" value={value.ugPercentage} onChange={(next) => onChange({ ...value, ugPercentage: next, name: "" })} />
      <MinimumField label="MBA Semester 1" value={value.mbaSemester1} onChange={(next) => onChange({ ...value, mbaSemester1: next, name: "" })} />
      <MinimumField label="MBA Semester 2" value={value.mbaSemester2} onChange={(next) => onChange({ ...value, mbaSemester2: next, name: "" })} />
      <MinimumField label="MBA Semester 3" value={value.mbaSemester3} onChange={(next) => onChange({ ...value, mbaSemester3: next, name: "" })} />
      <MinimumField label="MBA Semester 4" value={value.mbaSemester4} onChange={(next) => onChange({ ...value, mbaSemester4: next, name: "" })} />
    </div>
  );
}

function studentCount(count: number) {
  return `${count} ${count === 1 ? "student" : "students"}`;
}

function StudentDetails({ student, onBack }: { student: ConsolidatedStudent; onBack: () => void }) {
  const rows: Array<[string, string]> = [
    ["Name", student.name],
    ["Campus", placementCampusLabel(student.campus)],
    ["Year", placementDisplayValue(student.year)],
    ["Specialization", placementDisplayValue(student.specialization)],
    ["Section", placementDisplayValue(student.section)],
    ["10th Percentage", placementDisplayValue(student.tenthPercentage)],
    ["12th Percentage", placementDisplayValue(student.twelfthPercentage)],
    ["UG Degree", placementDisplayValue(student.ugDegree)],
    ["UG College", placementDisplayValue(student.ugCollege)],
    ["UG CGPA", placementDisplayValue(student.ugCgpa)],
    ["UG Percentage", placementDisplayValue(student.ugPercentage)],
    ["MBA Semester 1", placementDisplayValue(student.mbaSemester1)],
    ["MBA Semester 2", placementDisplayValue(student.mbaSemester2)],
    ["MBA Semester 3", placementDisplayValue(student.mbaSemester3)],
    ["MBA Semester 4", placementDisplayValue(student.mbaSemester4)],
  ];
  return (
    <div className="space-y-3">
      <Button type="button" variant="outline" onClick={onBack}>
        Back
      </Button>
      <dl className="grid gap-3 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-[var(--issm-muted)]">{label}</dt>
            <dd className="text-sm text-[var(--issm-navy)]">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function SelectField({
  label,
  value,
  options,
  optionValue,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  optionValue?: (option: string) => string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="space-y-1 text-sm">
      <span>{label}</span>
      <select className={fieldClass} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All</option>
        {options.map((option) => {
          const stored = optionValue ? optionValue(option) : option;
          return (
            <option key={stored} value={stored}>
              {option}
            </option>
          );
        })}
      </select>
    </label>
  );
}

function TextField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="space-y-1 text-sm">
      <span>{label}</span>
      <input className={fieldClass} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function MinimumField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <label className="space-y-1 text-sm">
      <span>{label}</span>
      <input
        className={fieldClass}
        inputMode="decimal"
        placeholder="Minimum"
        value={value ?? ""}
        onChange={(event) => {
          const text = event.target.value.trim();
          if (!text) {
            onChange(null);
            return;
          }
          const parsed = Number(text);
          onChange(Number.isFinite(parsed) ? parsed : null);
        }}
      />
    </label>
  );
}
