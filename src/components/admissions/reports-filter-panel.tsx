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

export type ReportsFilterDraft = {
  datePreset: AdmissionsReportFilters["datePreset"];
  from: string;
  to: string;
  programmeIds: string[];
  awardingUniversityId: string;
  counsellorUserIds: string[];
  source: string;
  assignedState: "" | "ASSIGNED" | "UNASSIGNED";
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
    assignedState: filters.assignedState ?? "",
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
}) {
  const [draft, setDraft] = useFilterDraft(applied, open);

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
        onApply(draft);
      }}
    >
      <div className="space-y-3">
        <AdmissionsFilterSection title="Period">
          <AdmissionsFilterDateRange
            id="report-filter-date"
            label="Date range"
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

        <AdmissionsFilterSection title="Scope">
          <AdmissionsFilterMultiSelect
            id="report-filter-programme"
            label="Programmes"
            values={draft.programmeIds}
            onChange={(programmeIds) => setDraft({ ...draft, programmeIds })}
            options={programmes.map((programme) => ({
              value: programme.id,
              label: `${programme.code} — ${programme.name}`,
            }))}
            searchPlaceholder="Search programmes…"
          />
          <AdmissionsFilterSearchableSelect
            id="report-filter-university"
            label="Awarding university"
            value={draft.awardingUniversityId}
            onChange={(awardingUniversityId) => setDraft({ ...draft, awardingUniversityId })}
            options={awardingUniversities.map((university) => ({
              value: university.id,
              label: `${university.code} — ${university.name}`,
            }))}
            searchPlaceholder="Search universities…"
            emptyValue=""
            placeholder="All"
          />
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
          <AdmissionsField id="report-filter-source" label="Source">
            <Input
              id="report-filter-source"
              value={draft.source}
              onChange={(event) => setDraft({ ...draft, source: event.target.value })}
              placeholder="e.g. WEBSITE"
              className={admissionsControlClassName}
            />
          </AdmissionsField>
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
