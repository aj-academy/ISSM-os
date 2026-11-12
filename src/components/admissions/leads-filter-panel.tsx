"use client";

import { Input } from "@/components/ui/input";
import {
  AdmissionsFilterDateRange,
  AdmissionsFilterPanel,
  AdmissionsFilterSearchableSelect,
  AdmissionsFilterSection,
  AdmissionsFilterSelect,
  AdmissionsField,
  admissionsControlClassName,
  useFilterDraft,
} from "@/components/admissions/ui";
import {
  ADMISSION_DATE_RANGE_PRESETS,
  ADMISSION_DATE_RANGE_PRESET_LABELS,
} from "@/lib/admissions/date-range-presets";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import {
  ADMISSION_LEAD_SOURCE_LABELS,
  ADMISSION_LEAD_SOURCES,
  ADMISSION_LEAD_STATUS_LABELS,
  ADMISSION_LEAD_STATUSES,
} from "@/types/admissions";

export type LeadDeskFilterDraft = {
  status: string;
  source: string;
  closingSource: string;
  assignedToUserId: string;
  programmeId: string;
  followUpDue: string;
  journey: string;
  campaign: string;
  createdPreset: string;
  createdFrom: string;
  createdTo: string;
  activityPreset: string;
  activityFrom: string;
  activityTo: string;
  followUpPreset: string;
  followUpFrom: string;
  followUpTo: string;
};

type StaffOption = { id: string; full_name: string };
type ProgrammeOption = { id: string; code: string; name: string };

export function leadDeskDraftFromFilters(filters: LeadDeskFilterDraft): LeadDeskFilterDraft {
  return { ...filters };
}

/**
 * Premium Lead Desk filter sheet/drawer.
 * Apply commits via onApply — does not change query semantics.
 */
export function AdmissionsLeadsFilterPanel({
  open,
  onClose,
  applied,
  onApply,
  onReset,
  activeSources,
  staffOptions,
  programmes,
}: {
  open: boolean;
  onClose: () => void;
  applied: LeadDeskFilterDraft;
  onApply: (draft: LeadDeskFilterDraft) => void;
  onReset: () => void;
  activeSources: AdmissionLeadSourceOption[];
  staffOptions: StaffOption[];
  programmes: ProgrammeOption[];
}) {
  const [draft, setDraft] = useFilterDraft(applied, open);

  const sourceOptions =
    activeSources.length > 0
      ? activeSources.map((source) => ({ value: source.code, label: source.name }))
      : ADMISSION_LEAD_SOURCES.map((code) => ({
          value: code,
          label: ADMISSION_LEAD_SOURCE_LABELS[code],
        }));

  const closingOptions = activeSources.map((source) => ({
    value: source.code,
    label: source.name,
  }));

  return (
    <AdmissionsFilterPanel
      open={open}
      onClose={onClose}
      title="Filter leads"
      description="Changes apply when you confirm. Cancel discards drafts."
      desktopVariant="drawer"
      onCancel={onClose}
      onReset={onReset}
      onApply={() => {
        if (
          draft.createdPreset === "CUSTOM" &&
          draft.createdFrom &&
          draft.createdTo &&
          draft.createdFrom > draft.createdTo
        ) {
          return;
        }
        onApply(draft);
      }}
    >
      <div className="space-y-3">
        <AdmissionsFilterSection title="Lead criteria">
          <AdmissionsFilterSelect
            id="lead-filter-status"
            label="Status"
            value={draft.status}
            onChange={(status) => setDraft({ ...draft, status })}
            options={ADMISSION_LEAD_STATUSES.map((status) => ({
              value: status,
              label: ADMISSION_LEAD_STATUS_LABELS[status],
            }))}
            emptyValue="ALL"
            placeholder="All"
          />
          <AdmissionsFilterSelect
            id="lead-filter-source"
            label="Primary source"
            value={draft.source}
            onChange={(source) => setDraft({ ...draft, source })}
            options={sourceOptions}
            emptyValue="ALL"
            placeholder="All"
          />
          <AdmissionsFilterSelect
            id="lead-filter-closing"
            label="Closing source"
            value={draft.closingSource}
            onChange={(closingSource) => setDraft({ ...draft, closingSource })}
            options={closingOptions}
            emptyValue="ALL"
            placeholder="All"
          />
          <AdmissionsFilterSelect
            id="lead-filter-journey"
            label="Journey"
            value={draft.journey}
            onChange={(journey) => setDraft({ ...draft, journey })}
            options={[
              { value: "NOT_APPLIED", label: "Not Applied" },
              { value: "HAS_APPLICATION", label: "Has Application" },
            ]}
            emptyValue="ALL"
            placeholder="All"
          />
        </AdmissionsFilterSection>

        <AdmissionsFilterSection title="Dates">
          <AdmissionsFilterDateRange
            id="lead-filter-created"
            label="Created date"
            value={{
              preset: draft.createdPreset,
              from: draft.createdFrom,
              to: draft.createdTo,
            }}
            onChange={(next) =>
              setDraft({
                ...draft,
                createdPreset: next.preset,
                createdFrom: next.from,
                createdTo: next.to,
              })
            }
            presets={ADMISSION_DATE_RANGE_PRESETS}
            presetLabels={ADMISSION_DATE_RANGE_PRESET_LABELS}
          />
          <AdmissionsFilterSelect
            id="lead-filter-activity"
            label="Last activity date"
            value={draft.activityPreset}
            onChange={(activityPreset) =>
              setDraft({
                ...draft,
                activityPreset,
                activityFrom: "",
                activityTo: "",
              })
            }
            options={ADMISSION_DATE_RANGE_PRESETS.filter((p) => p !== "ALL").map((preset) => ({
              value: preset,
              label: ADMISSION_DATE_RANGE_PRESET_LABELS[preset],
            }))}
            emptyValue="ALL"
            placeholder={ADMISSION_DATE_RANGE_PRESET_LABELS.ALL}
            includeEmptyOption
          />
          <AdmissionsFilterSelect
            id="lead-filter-followup-date"
            label="Next follow-up date"
            value={draft.followUpPreset}
            onChange={(followUpPreset) =>
              setDraft({
                ...draft,
                followUpPreset,
                followUpFrom: "",
                followUpTo: "",
              })
            }
            options={ADMISSION_DATE_RANGE_PRESETS.filter((p) => p !== "ALL").map((preset) => ({
              value: preset,
              label: ADMISSION_DATE_RANGE_PRESET_LABELS[preset],
            }))}
            emptyValue="ALL"
            placeholder={ADMISSION_DATE_RANGE_PRESET_LABELS.ALL}
            includeEmptyOption
          />
          <AdmissionsFilterSelect
            id="lead-filter-followup-due"
            label="Follow-up due"
            value={draft.followUpDue}
            onChange={(followUpDue) => setDraft({ ...draft, followUpDue })}
            options={[
              { value: "OVERDUE", label: "Overdue" },
              { value: "TODAY", label: "Today" },
              { value: "UPCOMING", label: "Upcoming" },
            ]}
            emptyValue="ALL"
            placeholder="All"
          />
        </AdmissionsFilterSection>

        <AdmissionsFilterSection title="Assignment & programme">
          <AdmissionsFilterSearchableSelect
            id="lead-filter-staff"
            label="Assigned staff"
            value={draft.assignedToUserId}
            onChange={(assignedToUserId) => setDraft({ ...draft, assignedToUserId })}
            options={staffOptions.map((staff) => ({
              value: staff.id,
              label: staff.full_name,
            }))}
            searchPlaceholder="Search staff…"
            placeholder="All"
            emptyValue=""
          />
          <AdmissionsFilterSearchableSelect
            id="lead-filter-programme"
            label="Programme"
            value={draft.programmeId}
            onChange={(programmeId) => setDraft({ ...draft, programmeId })}
            options={programmes.map((programme) => ({
              value: programme.id,
              label: `${programme.code} — ${programme.name}`,
            }))}
            searchPlaceholder="Search programmes…"
            placeholder="All"
            emptyValue=""
          />
          <AdmissionsField id="lead-filter-campaign" label="Campaign / form">
            <Input
              id="lead-filter-campaign"
              value={draft.campaign}
              onChange={(event) => setDraft({ ...draft, campaign: event.target.value })}
              placeholder="Campaign or form reference"
              className={admissionsControlClassName}
            />
          </AdmissionsField>
        </AdmissionsFilterSection>
      </div>
    </AdmissionsFilterPanel>
  );
}
