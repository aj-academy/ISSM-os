"use client";

import { Input } from "@/components/ui/input";
import {
  AdmissionsFilterDateRange,
  AdmissionsFilterMultiSelect,
  AdmissionsFilterPanel,
  AdmissionsFilterSearchableSelect,
  AdmissionsFilterSection,
  AdmissionsFilterSelect,
  AdmissionsField,
  admissionsControlClassName,
  useFilterDraft,
} from "@/components/admissions/ui";
import {
  ADMISSIONS_REPORT_DATE_PRESETS,
  ADMISSIONS_REPORT_DATE_PRESET_LABELS,
  type AdmissionsReportFilters,
} from "@/lib/admissions/reporting-filters";
import type { AdmissionsReportId } from "@/server/services/admissions/reporting";

type ProgrammeOption = { id: string; code: string; name: string };
type CounsellorOption = { id: string; full_name: string };
type SourceOption = { code: string; name: string };
type StatusOption = { value: string; label: string };

const CALL_DATE_PRESETS = ["ALL", ...ADMISSIONS_REPORT_DATE_PRESETS] as const;
const CALL_DATE_PRESET_LABELS: Record<string, string> = {
  ALL: "All call dates",
  ...ADMISSIONS_REPORT_DATE_PRESET_LABELS,
};

export type ReportsFilterDraft = {
  datePreset: AdmissionsReportFilters["datePreset"];
  from: string;
  to: string;
  programmeIds: string[];
  awardingUniversityId: string;
  counsellorUserIds: string[];
  source: string;
  sources: string[];
  assignedState: "" | "ASSIGNED" | "UNASSIGNED";
  leadStatus: string;
  callStatus: string;
  contactedState: "" | "CONTACTED" | "NOT_CONTACTED";
  callDatePreset: AdmissionsReportFilters["callDatePreset"];
  callFrom: string;
  callTo: string;
};

export function reportsDraftFromFilters(filters: AdmissionsReportFilters): ReportsFilterDraft {
  return {
    datePreset: filters.datePreset,
    from: filters.from ?? "",
    to: filters.to ?? "",
    programmeIds:
      filters.programmeIds.length > 0
        ? filters.programmeIds
        : filters.programmeId
          ? [filters.programmeId]
          : [],
    awardingUniversityId: filters.awardingUniversityId ?? "",
    counsellorUserIds:
      filters.counsellorUserIds.length > 0
        ? filters.counsellorUserIds
        : filters.counsellorUserId
          ? [filters.counsellorUserId]
          : [],
    source: filters.source ?? "",
    sources:
      filters.sources.length > 0
        ? filters.sources
        : filters.source
          ? [filters.source.toUpperCase()]
          : [],
    assignedState: filters.assignedState ?? "",
    leadStatus: filters.leadStatus ?? "",
    callStatus: filters.callStatus ?? "",
    contactedState: filters.contactedState ?? "",
    callDatePreset: filters.callDatePreset ?? "ALL",
    callFrom: filters.callFrom ?? "",
    callTo: filters.callTo ?? "",
  };
}

export function AdmissionsReportsFilterPanel({
  open,
  onClose,
  applied,
  onApply,
  onReset,
  programmes,
  awardingUniversities,
  counsellors,
  canViewTeamReports,
  reportId,
  sourceOptions = [],
  leadStatusOptions = [],
  callStatusOptions = [],
}: {
  open: boolean;
  onClose: () => void;
  applied: ReportsFilterDraft;
  onApply: (draft: ReportsFilterDraft) => void;
  onReset: () => void;
  programmes: ProgrammeOption[];
  awardingUniversities: ProgrammeOption[];
  counsellors: CounsellorOption[];
  canViewTeamReports: boolean;
  reportId: AdmissionsReportId;
  sourceOptions?: SourceOption[];
  leadStatusOptions?: StatusOption[];
  callStatusOptions?: StatusOption[];
}) {
  const [draft, setDraft] = useFilterDraft(applied, open);
  const sourceLead = reportId === "SOURCE_LEAD";

  return (
    <AdmissionsFilterPanel
      open={open}
      onClose={onClose}
      title="Report filters"
      description="Period and scope for this report."
      desktopVariant="popover"
      onCancel={onClose}
      onReset={onReset}
      onApply={() => {
        if (draft.datePreset === "CUSTOM" && draft.from && draft.to && draft.from > draft.to) {
          return;
        }
        if (
          draft.callDatePreset === "CUSTOM" &&
          draft.callFrom &&
          draft.callTo &&
          draft.callFrom > draft.callTo
        ) {
          return;
        }
        onApply(draft);
      }}
    >
      <div className="space-y-3">
        <AdmissionsFilterSection title={sourceLead ? "Lead created date" : "Period"}>
          <AdmissionsFilterDateRange
            id="report-filter-date"
            label={sourceLead ? "Lead created date" : "Date range"}
            value={{
              preset: draft.datePreset,
              from: draft.from,
              to: draft.to,
            }}
            onChange={(next) =>
              setDraft({
                ...draft,
                datePreset: next.preset as AdmissionsReportFilters["datePreset"],
                from: next.from,
                to: next.to,
              })
            }
            presets={ADMISSIONS_REPORT_DATE_PRESETS}
            presetLabels={ADMISSIONS_REPORT_DATE_PRESET_LABELS}
          />
        </AdmissionsFilterSection>

        {sourceLead ? (
          <AdmissionsFilterSection title="Call activity date">
            <AdmissionsFilterDateRange
              id="report-filter-call-date"
              label="Call activity date"
              value={{
                preset: draft.callDatePreset,
                from: draft.callFrom,
                to: draft.callTo,
              }}
              onChange={(next) =>
                setDraft({
                  ...draft,
                  callDatePreset: next.preset as ReportsFilterDraft["callDatePreset"],
                  callFrom: next.from,
                  callTo: next.to,
                })
              }
              presets={CALL_DATE_PRESETS}
              presetLabels={CALL_DATE_PRESET_LABELS}
            />
          </AdmissionsFilterSection>
        ) : null}

        <AdmissionsFilterSection title="Scope">
          <AdmissionsFilterMultiSelect
            id="report-filter-programme"
            label="Programmes"
            values={draft.programmeIds}
            onChange={(programmeIds) => setDraft({ ...draft, programmeIds })}
            options={programmes.map((programme) => ({
              value: programme.id,
              label: `${programme.code} · ${programme.name}`,
            }))}
            searchPlaceholder="Search programmes…"
          />
          {!sourceLead ? (
            <AdmissionsFilterSearchableSelect
              id="report-filter-university"
              label="Awarding university"
              value={draft.awardingUniversityId}
              onChange={(awardingUniversityId) => setDraft({ ...draft, awardingUniversityId })}
              options={awardingUniversities.map((university) => ({
                value: university.id,
                label: `${university.code} · ${university.name}`,
              }))}
              searchPlaceholder="Search universities…"
              emptyValue=""
              placeholder="All"
            />
          ) : null}
          {canViewTeamReports ? (
            <AdmissionsFilterMultiSelect
              id="report-filter-counsellor"
              label="Counsellors"
              values={draft.counsellorUserIds}
              onChange={(counsellorUserIds) => setDraft({ ...draft, counsellorUserIds })}
              options={counsellors.map((counsellor) => ({
                value: counsellor.id,
                label: counsellor.full_name,
              }))}
              searchPlaceholder="Search employees…"
            />
          ) : null}
          {sourceLead ? (
            <AdmissionsFilterMultiSelect
              id="report-filter-sources"
              label="Lead sources"
              values={draft.sources}
              onChange={(sources) => setDraft({ ...draft, sources, source: sources[0] ?? "" })}
              options={sourceOptions.map((source) => ({
                value: source.code,
                label: source.name,
              }))}
              searchPlaceholder="Search sources…"
            />
          ) : (
            <AdmissionsField id="report-filter-source" label="Source">
              <Input
                id="report-filter-source"
                value={draft.source}
                onChange={(event) => setDraft({ ...draft, source: event.target.value })}
                placeholder="e.g. WEBSITE"
                className={admissionsControlClassName}
              />
            </AdmissionsField>
          )}
          {sourceLead ? (
            <>
              <AdmissionsFilterSelect
                id="report-filter-lead-status"
                label="Lead status"
                value={draft.leadStatus}
                onChange={(leadStatus) => setDraft({ ...draft, leadStatus })}
                options={leadStatusOptions}
                emptyValue=""
                placeholder="All"
              />
              <AdmissionsFilterSelect
                id="report-filter-call-status"
                label="Call status"
                value={draft.callStatus}
                onChange={(callStatus) => setDraft({ ...draft, callStatus })}
                options={callStatusOptions}
                emptyValue=""
                placeholder="All"
              />
              <AdmissionsFilterSelect
                id="report-filter-contacted"
                label="Contacted / not contacted"
                value={draft.contactedState}
                onChange={(contactedState) =>
                  setDraft({
                    ...draft,
                    contactedState:
                      (contactedState as ReportsFilterDraft["contactedState"]) || "",
                  })
                }
                options={[
                  { value: "CONTACTED", label: "Contacted" },
                  { value: "NOT_CONTACTED", label: "Not contacted" },
                ]}
                emptyValue=""
                placeholder="All"
              />
            </>
          ) : null}
          {reportId === "LEAD" ? (
            <AdmissionsFilterSelect
              id="report-filter-assigned"
              label="Assigned / unassigned"
              value={draft.assignedState}
              onChange={(assignedState) =>
                setDraft({
                  ...draft,
                  assignedState: (assignedState as ReportsFilterDraft["assignedState"]) || "",
                })
              }
              options={[
                { value: "ASSIGNED", label: "Assigned" },
                { value: "UNASSIGNED", label: "Unassigned" },
              ]}
              emptyValue=""
              placeholder="All"
            />
          ) : null}
        </AdmissionsFilterSection>
      </div>
    </AdmissionsFilterPanel>
  );
}
