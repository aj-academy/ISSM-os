"use client";

import { Input } from "@/components/ui/input";
import {
  AdmissionsFilterDateRange,
  AdmissionsFilterMultiSelect,
  AdmissionsFilterPanel,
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
import { encodeFilterCsv, splitFilterCsv } from "@/lib/admissions/lead-filter-multi";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import {
  LEAD_CREATION_METHOD_CODES,
  LEAD_CREATION_METHOD_LABELS,
} from "@/lib/admissions/lead-contribution-attribution";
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
  createdByUserId: string;
  vendor: string;
  creationMethod: string;
  importPreset: string;
  importFrom: string;
  importTo: string;
};

type StaffOption = { id: string; full_name: string };
type ProgrammeOption = { id: string; code: string; name: string };

export function leadDeskDraftFromFilters(filters: LeadDeskFilterDraft): LeadDeskFilterDraft {
  return { ...filters };
}

/**
 * Premium Lead Desk filter sheet/drawer.
 * Apply commits via onApply — multi-select values encode as CSV for listLeads.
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
  showStaffAssignmentFilter = true,
}: {
  open: boolean;
  onClose: () => void;
  applied: LeadDeskFilterDraft;
  onApply: (draft: LeadDeskFilterDraft) => void;
  onReset: () => void;
  activeSources: AdmissionLeadSourceOption[];
  staffOptions: StaffOption[];
  programmes: ProgrammeOption[];
  showStaffAssignmentFilter?: boolean;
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

  const statusValues = splitFilterCsv(draft.status === "ALL" ? "" : draft.status);
  const sourceValues = splitFilterCsv(draft.source === "ALL" ? "" : draft.source);
  const assignedValues = splitFilterCsv(draft.assignedToUserId);
  const programmeValues = splitFilterCsv(draft.programmeId);
  const createdByValues = splitFilterCsv(draft.createdByUserId);
  const vendorValues = splitFilterCsv(draft.vendor === "ALL" ? "" : draft.vendor);
  const creationMethodValues = splitFilterCsv(
    draft.creationMethod === "ALL" ? "" : draft.creationMethod,
  );
  const vendorOptions = (
    activeSources.length > 0
      ? activeSources.filter(
          (source) => source.category === "VENDOR" || source.category === "PARTNER",
        )
      : []
  ).map((source) => ({ value: source.code, label: source.name }));

  return (
    <AdmissionsFilterPanel
      open={open}
      onClose={onClose}
      title="Filter leads"
      description="Select one or more values, then apply. Cancel discards drafts."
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
      <div className="space-y-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <AdmissionsFilterSection title="Lead criteria">
          <AdmissionsFilterMultiSelect
            id="lead-filter-status"
            label="Lead status"
            values={statusValues}
            onChange={(values) =>
              setDraft({
                ...draft,
                status: values.length ? encodeFilterCsv(values) : "ALL",
              })
            }
            options={ADMISSION_LEAD_STATUSES.map((status) => ({
              value: status,
              label: ADMISSION_LEAD_STATUS_LABELS[status],
            }))}
            searchPlaceholder="Search statuses…"
          />
          <AdmissionsFilterMultiSelect
            id="lead-filter-source"
            label="Lead source"
            values={sourceValues}
            onChange={(values) =>
              setDraft({
                ...draft,
                source: values.length ? encodeFilterCsv(values) : "ALL",
              })
            }
            options={sourceOptions}
            searchPlaceholder="Search sources…"
          />
          {vendorOptions.length > 0 ? (
            <AdmissionsFilterMultiSelect
              id="lead-filter-vendor"
              label="Vendor"
              values={vendorValues}
              onChange={(values) =>
                setDraft({
                  ...draft,
                  vendor: values.length ? encodeFilterCsv(values) : "ALL",
                })
              }
              options={vendorOptions}
              searchPlaceholder="Search vendors…"
            />
          ) : null}
          <AdmissionsFilterMultiSelect
            id="lead-filter-creation-method"
            label="Creation method"
            values={creationMethodValues}
            onChange={(values) =>
              setDraft({
                ...draft,
                creationMethod: values.length ? encodeFilterCsv(values) : "ALL",
              })
            }
            options={LEAD_CREATION_METHOD_CODES.filter((code) => code !== "UNKNOWN").map(
              (code) => ({
                value: code,
                label: LEAD_CREATION_METHOD_LABELS[code],
              }),
            )}
            searchPlaceholder="Search methods…"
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
            label="Qualified / converted state"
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
          <AdmissionsFilterDateRange
            id="lead-filter-import"
            label="Import date"
            value={{
              preset: draft.importPreset,
              from: draft.importFrom,
              to: draft.importTo,
            }}
            onChange={(next) =>
              setDraft({
                ...draft,
                importPreset: next.preset,
                importFrom: next.from,
                importTo: next.to,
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
          {showStaffAssignmentFilter ? (
            <AdmissionsFilterMultiSelect
              id="lead-filter-added-by"
              label="Added / uploaded by"
              values={createdByValues}
              onChange={(values) =>
                setDraft({
                  ...draft,
                  createdByUserId: values.length ? encodeFilterCsv(values) : "",
                })
              }
              options={staffOptions.map((staff) => ({
                value: staff.id,
                label: staff.full_name,
              }))}
              searchPlaceholder="Search contributors…"
            />
          ) : null}
          {showStaffAssignmentFilter ? (
            <AdmissionsFilterMultiSelect
              id="lead-filter-staff"
              label="Assigned counsellor"
              values={assignedValues}
              onChange={(values) =>
                setDraft({
                  ...draft,
                  assignedToUserId: values.length ? encodeFilterCsv(values) : "",
                })
              }
              options={staffOptions.map((staff) => ({
                value: staff.id,
                label: staff.full_name,
              }))}
              searchPlaceholder="Search staff…"
            />
          ) : null}
          <AdmissionsFilterMultiSelect
            id="lead-filter-programme"
            label="Programme"
            values={programmeValues}
            onChange={(values) =>
              setDraft({
                ...draft,
                programmeId: values.length ? encodeFilterCsv(values) : "",
              })
            }
            options={programmes.map((programme) => ({
              value: programme.id,
              label: `${programme.code} — ${programme.name}`,
            }))}
            searchPlaceholder="Search programmes…"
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
