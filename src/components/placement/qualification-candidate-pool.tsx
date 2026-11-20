"use client";

import { useMemo, useRef, useState } from "react";
import { Plus, Search, UserPlus, UserRound, Users } from "lucide-react";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { PlacementModal, PlacementModalFooter } from "@/components/placement/placement-modal";
import { PlacementStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementPageHeader,
  PlacementStaffSurface,
  PlacementSummaryStats,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { PLACEMENT_FILTER_SELECT, PLACEMENT_TD } from "@/components/placement/placement-table";
import { Button } from "@/components/ui/button";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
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
  participatingCount = 0,
}: {
  drive: Record<string, unknown>;
  dataset: ConsolidatedStudent[];
  configured: boolean;
  loadError?: string;
  participatingCount?: number;
}) {
  const driveId = String(drive.id);
  const status = String(drive.status) as PlacementDriveStatus;
  const readOnly = status !== "DRAFT" && status !== "OPEN";
  const audience = (drive.application_audience === "OPEN" ? "OPEN" : "RESTRICTED") as PlacementApplicationAudience;
  const audienceLocked = status === "COMPLETED" || status === "CANCELLED";
  const { ask, report } = useGuardedMutation();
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
  const [rosterCampus, setRosterCampus] = useState("");
  const [rosterYear, setRosterYear] = useState("");
  const [rosterSpec, setRosterSpec] = useState("");
  const [rosterStatus, setRosterStatus] = useState<"ALL" | "CRITERIA" | "MANUAL">("ALL");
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
  const generatedIds = useMemo(
    () => new Set(generated.map((student) => student.studentId)),
    [generated],
  );
  const manualIds = useMemo(
    () => new Set(manualStudents.map((student) => student.studentId)),
    [manualStudents],
  );
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return poolStudents.filter((student) => {
      if (term && !student.name.toLowerCase().includes(term)) return false;
      if (rosterCampus === "NOT_SET") {
        if (student.campus) return false;
      } else if (rosterCampus && student.campus !== rosterCampus) {
        return false;
      }
      if (rosterYear && student.year !== rosterYear) return false;
      if (rosterSpec && student.specialization !== rosterSpec) return false;
      if (rosterStatus === "CRITERIA" && !generatedIds.has(student.studentId)) return false;
      if (rosterStatus === "MANUAL" && !manualIds.has(student.studentId)) return false;
      return true;
    });
  }, [
    generatedIds,
    manualIds,
    poolStudents,
    rosterCampus,
    rosterSpec,
    rosterStatus,
    rosterYear,
    search,
  ]);
  const addedIds = useMemo(() => new Set(poolStudents.map((student) => student.studentId)), [poolStudents]);
  const manualHits = useMemo(
    () => dataset.filter((student) => matchesQualificationFilter(student, { ...manualFilter, name: manualQuery })),
    [dataset, manualFilter, manualQuery],
  );
  const detailStudent = dataset.find((student) => student.studentId === detailId) ?? null;
  const summary = applied ? qualificationCriteriaSummary(applied) : "";

  // Non-memoized (selection-dependent getValue closures), same as selection-stage-workspace.
  const poolColumns: IssmDataTableColumn<ConsolidatedStudent>[] = [
    {
      key: "student",
      label: "Student",
      getValue: (student) => `${student.name} ${placementDisplayValue(student.section)}`,
    },
    {
      key: "campus",
      label: "Campus",
      getValue: (student) => placementCampusLabel(student.campus),
    },
    { key: "year", label: "Year", getValue: (student) => placementDisplayValue(student.year) },
    {
      key: "specialization",
      label: "Specialization",
      getValue: (student) => placementDisplayValue(student.specialization),
    },
    {
      key: "qualification",
      label: "Qualification",
      getValue: (student) =>
        generatedIds.has(student.studentId)
          ? "Qualified"
          : manualIds.has(student.studentId)
            ? "Manual"
            : "Candidate",
    },
    { key: "status", label: "Candidate Status", getValue: () => "Selected" },
  ];

  const pickerColumns: IssmDataTableColumn<ConsolidatedStudent>[] = [
    { key: "select", label: "Select", sortable: false, getValue: () => "" },
    { key: "name", label: "Name", getValue: (student) => student.name },
    {
      key: "campus",
      label: "Campus",
      getValue: (student) => placementCampusLabel(student.campus),
    },
    { key: "year", label: "Year", getValue: (student) => placementDisplayValue(student.year) },
    {
      key: "specialization",
      label: "Specialization",
      getValue: (student) => placementDisplayValue(student.specialization),
    },
    {
      key: "section",
      label: "Section",
      getValue: (student) => placementDisplayValue(student.section),
    },
    {
      key: "status",
      label: "Status",
      getValue: (student) => (addedIds.has(student.studentId) ? "Added" : ""),
    },
    { key: "details", label: "Details", sortable: false, getValue: () => "" },
  ];

  function applyCriteria() {
    setApplied({ ...draft, name: "" });
    setCriteriaOpen(false);
    setSearch("");
  }

  function openAddCandidates() {
    setSelecting(true);
    setPickedIds([]);
    setDetailId(null);
  }

  function selectVisible() {
    const ids = manualHits.filter((student) => !addedIds.has(student.studentId)).map((student) => student.studentId);
    setPickedIds((current) => [...new Set([...current, ...ids])]);
  }

  async function addManualStudents() {
    if (addingLock.current) return;
    const chosen = dataset.filter((student) => pickedIds.includes(student.studentId) && !addedIds.has(student.studentId));
    if (chosen.length === 0) return;
    const accepted = await ask("UPDATE", {
      title: "Add these candidates?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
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
    const notice = blocked ?? (added.length === 1 ? "1 student added" : `${added.length} students added`);
    setManualNotice(notice);
    report(
      { ok: !blocked, message: notice },
      { partial: Boolean(blocked) && added.length > 0, error: "Unable to add the selected students. Please try again." },
    );
  }

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-[var(--issm-muted)]">{loadError}</p> : null}

      <PlacementPageHeader
        title="Candidate Pool"
        description="Discover and select candidates for this drive."
        actions={
          readOnly ? null : (
            <Button type="button" onClick={openAddCandidates}>
              <Plus className="h-4 w-4" aria-hidden />
              Add Candidates
            </Button>
          )
        }
      />

      <PlacementSummaryStats
        items={[
          { label: "Total Students", value: dataset.length, icon: Users },
          { label: "Qualified Candidates", value: generated.length, icon: Search },
          { label: "Selected Candidates", value: poolStudents.length, icon: UserPlus },
          { label: "Participating", value: participatingCount, icon: UserRound },
        ]}
      />

      <section className="grid gap-3 lg:grid-cols-3" aria-label="Candidate entry methods">
        <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-4">
          <p className="text-sm font-semibold text-[#102A43]">Qualification Based</p>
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
        <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-4">
          <p className="text-sm font-semibold text-[#102A43]">Manual Selection</p>
          <p className="mt-1 text-sm text-[var(--issm-muted)]">
            {manualStudents.length > 0 ? `${manualStudents.length} selected` : "Not selected"}
          </p>
          {readOnly ? null : (
            <Button type="button" className="mt-3" variant="outline" onClick={openAddCandidates}>
              Select Students
            </Button>
          )}
        </div>
        <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-4">
          <p className="text-sm font-semibold text-[#102A43]">Open to Students</p>
          <p className="mt-1 text-sm text-[var(--issm-muted)]">
            Audience · {audience === "OPEN" ? "Open" : "Restricted"}
          </p>
          {audienceLocked ? null : (
            <form data-issm-confirm="save" action={audienceAction} className="mt-3">
              <input type="hidden" name="id" value={driveId} />
              <input
                type="hidden"
                name="applicationAudience"
                value={audience === "OPEN" ? "RESTRICTED" : "OPEN"}
              />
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

      {applied ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#E5E7EB] bg-[#F6F8FB] px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--issm-muted)]">Qualification Criteria</p>
            <p className="mt-0.5 text-sm font-medium text-[#102A43]">{summary || "All students"}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDraft(applied);
              setCriteriaOpen(true);
            }}
          >
            Edit Criteria
          </Button>
        </div>
      ) : null}

      {manualNotice ? <PlacementFeedback ok={manualOk} message={manualNotice} /> : null}

      <PlacementStaffSurface className="space-y-4">
        <PlacementToolbar className="lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(7rem,1fr)_minmax(7rem,1fr)_minmax(8rem,1.1fr)_minmax(8rem,1fr)] lg:items-end">
          <label className="relative min-w-0 block">
            <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">Search</span>
            <Search
              className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-[var(--issm-muted)]"
              aria-hidden
            />
            <input
              className={`${fieldClass} h-10 rounded-[10px] border-[#E5E7EB] pl-9`}
              placeholder="Search students..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">Campus</span>
            <select
              className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
              value={rosterCampus}
              onChange={(event) => setRosterCampus(event.target.value)}
            >
              <option value="">All</option>
              {PLACEMENT_CAMPUSES.map((campus) => (
                <option key={campus} value={campus}>
                  {campus}
                </option>
              ))}
              <option value="NOT_SET">Not Set</option>
            </select>
          </label>
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">Year</span>
            <select
              className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
              value={rosterYear}
              onChange={(event) => setRosterYear(event.target.value)}
            >
              <option value="">All</option>
              {PLACEMENT_YEARS.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">
              Specialization
            </span>
            <select
              className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
              value={rosterSpec}
              onChange={(event) => setRosterSpec(event.target.value)}
            >
              <option value="">All</option>
              {PLACEMENT_SPECIALIZATIONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">Status</span>
            <select
              className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
              value={rosterStatus}
              onChange={(event) =>
                setRosterStatus(event.target.value as "ALL" | "CRITERIA" | "MANUAL")
              }
            >
              <option value="ALL">All</option>
              <option value="CRITERIA">Qualified</option>
              <option value="MANUAL">Manual</option>
            </select>
          </label>
        </PlacementToolbar>

        {!applied && manualStudents.length === 0 ? (
          <PlacementEmptyState
            icon={Users}
            title="No candidates identified yet"
            description="Set qualification criteria or select students manually to build the candidate pool."
            action={
              readOnly ? null : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDraft(emptyQualificationFilter());
                      setCriteriaOpen(true);
                    }}
                  >
                    Set Criteria
                  </Button>
                  <Button type="button" size="sm" onClick={openAddCandidates}>
                    Select Students
                  </Button>
                </div>
              )
            }
          />
        ) : null}

        {applied && generated.length === 0 && manualStudents.length === 0 ? (
          <div className="space-y-3 rounded-[14px] border border-[#E5E7EB] bg-[#F6F8FB] p-4">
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
        ) : null}

        {(applied || manualStudents.length > 0) &&
        !(applied && generated.length === 0 && manualStudents.length === 0) ? (
          visible.length === 0 ? (
            <PlacementEmptyState
              icon={Search}
              title="No candidates match these filters"
              description="Try clearing search or filters."
            />
          ) : (
            <div className="issm-placements-directory">
              <IssmDataTable
                tableId="placement-qualification-pool"
                rows={visible}
                columns={poolColumns}
                getRowKey={(student) => student.studentId}
                emptyMessage="No candidates match these filters."
                searchPlaceholder="Search candidates…"
                tableClassName="min-w-[800px]"
                renderRow={(student) => {
                  const byCriteria = generatedIds.has(student.studentId);
                  const byManual = manualIds.has(student.studentId);
                  return (
                    <>
                      <td className={PLACEMENT_TD}>
                        <p className="font-semibold text-[#102A43]">{student.name}</p>
                        <p className="text-xs text-[var(--issm-muted)]">
                          {placementDisplayValue(student.section)}
                        </p>
                      </td>
                      <td className={PLACEMENT_TD}>{placementCampusLabel(student.campus)}</td>
                      <td className={PLACEMENT_TD}>{placementDisplayValue(student.year)}</td>
                      <td className={PLACEMENT_TD}>
                        {placementDisplayValue(student.specialization)}
                      </td>
                      <td className={PLACEMENT_TD}>
                        <PlacementStatusBadge
                          label={byCriteria ? "Qualified" : byManual ? "Manual" : "Candidate"}
                          tone={byCriteria ? "success" : "info"}
                        />
                      </td>
                      <td className={PLACEMENT_TD}>
                        <PlacementStatusBadge label="Selected" tone="info" />
                      </td>
                    </>
                  );
                }}
              />
            </div>
          )
        ) : null}
      </PlacementStaffSurface>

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
                <div className="issm-placements-directory">
                  <IssmDataTable
                    tableId="placement-qualification-picker"
                    rows={manualHits}
                    columns={pickerColumns}
                    getRowKey={(student) => student.studentId}
                    emptyMessage="No students match these filters."
                    searchPlaceholder="Filter results…"
                    tableClassName="min-w-[720px]"
                    renderRow={(student) => {
                      const added = addedIds.has(student.studentId);
                      return (
                        <>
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
                        </>
                      );
                    }}
                  />
                </div>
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
