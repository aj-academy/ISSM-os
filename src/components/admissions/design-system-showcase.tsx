"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsActionCard,
  AdmissionsBreadcrumbs,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterChips,
  AdmissionsFilterDateRange,
  AdmissionsFilterMultiSelect,
  AdmissionsFilterPanel,
  AdmissionsFilterSearch,
  AdmissionsFilterSection,
  AdmissionsFilterSelect,
  AdmissionsFilterTrigger,
  AdmissionsFormGrid,
  AdmissionsKpiGrid,
  AdmissionsLoadingButton,
  AdmissionsLoadingState,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsSkeletonStatRow,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  AdmissionsStatusKindBadge,
  AdmissionsSummaryCard,
  ADMISSIONS_STATUS_KINDS,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { AdmissionsNavigationPreview } from "@/components/admissions/nav";
import { ADMISSIONS_ICONS, ISSM_PREMIUM_PALETTE } from "@/lib/admissions/design-system";

const SWATCHES: Array<{ name: string; value: string; note: string }> = [
  { name: "Navy", value: ISSM_PREMIUM_PALETTE.navy, note: "Institutional emphasis" },
  { name: "Action", value: ISSM_PREMIUM_PALETTE.accent, note: "Primary CTA only" },
  { name: "Canvas", value: ISSM_PREMIUM_PALETTE.canvas, note: "App background" },
  { name: "Surface", value: ISSM_PREMIUM_PALETTE.surface, note: "Cards / panels" },
  { name: "Ink", value: ISSM_PREMIUM_PALETTE.ink, note: "Primary text" },
  { name: "Muted", value: ISSM_PREMIUM_PALETTE.muted, note: "Supporting text" },
  { name: "Success", value: ISSM_PREMIUM_PALETTE.success, note: "Completed / confirmed" },
  { name: "Warning", value: ISSM_PREMIUM_PALETTE.warning, note: "Attention" },
  { name: "Error", value: ISSM_PREMIUM_PALETTE.error, note: "Failures / blockers" },
];

/**
 * Synthetic design-system gallery for development / admin preview.
 * No production data and no WhatsApp send behaviour.
 */
export function AdmissionsDesignSystemShowcase() {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [searchDemo, setSearchDemo] = useState("");
  const [employeeDemo, setEmployeeDemo] = useState<string[]>([]);
  const [dateDemo, setDateDemo] = useState({
    preset: "LAST_30_DAYS",
    from: "",
    to: "",
  });

  return (
    <div className="issm-adm-content-frame space-y-8 pb-10">
      <AdmissionsPageHeader
        title="Admissions design system"
        description="Premium token and primitive gallery — synthetic samples only."
        breadcrumb={
          <AdmissionsBreadcrumbs
            items={[
              { label: "Admissions", href: "/admissions/dashboard" },
              { label: "Design system" },
            ]}
          />
        }
        meta="Prompt 02 foundation · Inter · Lucide"
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => setFiltersOpen(true)}>
            Open filter panel
          </Button>
        }
      />

      <AdmissionsSectionCard title="Colour palette" description="Semantic candidates with reserved accent usage.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {SWATCHES.map((swatch) => (
            <div key={swatch.name} className="min-w-0 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] p-2">
              <div
                className="mb-2 h-12 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)]"
                style={{ background: swatch.value }}
                aria-hidden
              />
              <p className="m-0 text-[length:var(--issm-adm-meta)] font-semibold text-[var(--issm-ink)]">
                {swatch.name}
              </p>
              <p className="m-0 font-mono text-[11px] text-[var(--issm-muted)]">{swatch.value}</p>
              <p className="m-0 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">{swatch.note}</p>
            </div>
          ))}
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Typography" description="Page → section → body → meta hierarchy.">
        <div className="space-y-2">
          <p className="m-0 text-[length:var(--issm-adm-title)] font-bold text-[var(--issm-ink)]">
            Page title · Follow-ups / My Work
          </p>
          <p className="m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]">
            Section heading · Today’s queue
          </p>
          <p className="m-0 text-[length:var(--issm-adm-kpi)] font-bold tabular-nums text-[var(--issm-ink)]">
            128
          </p>
          <p className="m-0 text-[length:var(--issm-adm-body)] text-[var(--issm-ink)]">
            Body copy stays readable on mobile at 14px with comfortable line height.
          </p>
          <p className="m-0 text-[length:var(--issm-adm-meta)] text-[var(--issm-muted)]">
            Supporting text · programme and counsellor context
          </p>
          <p className="m-0 text-[length:var(--issm-adm-label)] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Field label
          </p>
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button">Primary</Button>
          <Button type="button" variant="navy">
            Secondary
          </Button>
          <Button type="button" variant="outline">
            Outline
          </Button>
          <Button type="button" variant="ghost">
            Ghost
          </Button>
          <Button type="button" variant="destructive">
            Destructive
          </Button>
          <Button type="button" size="icon" aria-label="Search sample">
            <ADMISSIONS_ICONS.search className="h-4 w-4" aria-hidden />
          </Button>
          <AdmissionsLoadingButton
            type="button"
            loading={loadingDemo}
            loadingLabel="Saving…"
            onClick={() => {
              setLoadingDemo(true);
              window.setTimeout(() => setLoadingDemo(false), 1200);
            }}
          >
            Save sample
          </AdmissionsLoadingButton>
          <Button type="button" disabled>
            Disabled
          </Button>
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Status badges" description="Labels accompany every tone.">
        <div className="flex flex-wrap gap-2">
          {ADMISSIONS_STATUS_KINDS.map((kind) => (
            <AdmissionsStatusKindBadge key={kind} kind={kind} />
          ))}
          <AdmissionsStatusBadge label="Info sample" tone="info" />
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="KPI grid" description="Responsive 2 / 3 / 4 / 6 column behaviour.">
        <AdmissionsKpiGrid>
          <AdmissionsStatCard label="New leads" value={42} tone="brand" hint="Last 7 days" />
          <AdmissionsStatCard label="Due today" value={7} tone="warning" />
          <AdmissionsStatCard label="Offers out" value={15} tone="default" />
          <AdmissionsStatCard label="Confirmed" value={9} tone="success" />
        </AdmissionsKpiGrid>
      </AdmissionsSectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <AdmissionsSummaryCard
          title="Aarav Krishnamurthy"
          subtitle="MBA · Evening · Bengaluru campus preference"
          meta="Lead LD-10422 · Counsellor Priya"
          status={<AdmissionsStatusKindBadge kind="QUALIFIED" />}
          actions={
            <Button type="button" size="sm" variant="outline">
              Open
            </Button>
          }
        />
        <AdmissionsActionCard
          title="Documents pending"
          description="3 applications waiting for verification."
          icon="documents"
          tone="warning"
          href="/admissions/documents"
        />
      </div>

      <AdmissionsSectionCard title="Forms">
        <AdmissionsFormGrid>
          <AdmissionsField id="ds-name" label="Applicant name" required>
            <Input id="ds-name" defaultValue="Sample Student" />
          </AdmissionsField>
          <AdmissionsField id="ds-programme" label="Programme" help="Synthetic option list.">
            <select id="ds-programme" className={admissionsControlClassName} defaultValue="mba">
              <option value="mba">MBA</option>
              <option value="bba">BBA</option>
            </select>
          </AdmissionsField>
          <AdmissionsField id="ds-date" label="Follow-up date">
            <Input id="ds-date" type="date" defaultValue="2026-11-01" />
          </AdmissionsField>
          <AdmissionsField id="ds-error" label="Mobile" error="Enter a valid 10-digit mobile number.">
            <Input id="ds-error" defaultValue="98" aria-invalid />
          </AdmissionsField>
        </AdmissionsFormGrid>
      </AdmissionsSectionCard>

      <div className="grid gap-4 lg:grid-cols-3">
        <AdmissionsLoadingState label="Loading work queue…" />
        <AdmissionsEmptyState
          title="No tasks due today"
          description="You're clear for the selected filters."
        />
        <AdmissionsErrorState
          title="Unable to load work queue"
          description="Something went wrong. Please try again."
          onRetry={() => undefined}
        />
      </div>

      <AdmissionsSectionCard title="Loading skeletons">
        <AdmissionsSkeletonStatRow count={4} />
      </AdmissionsSectionCard>

      <AdmissionsNavigationPreview />

      <AdmissionsSectionCard title="Icons" description="Canonical Lucide map for Admissions actions.">
        <div className="flex flex-wrap gap-3">
          {(Object.keys(ADMISSIONS_ICONS) as Array<keyof typeof ADMISSIONS_ICONS>).map((name) => {
            const Icon = ADMISSIONS_ICONS[name];
            return (
              <div
                key={name}
                className="flex w-24 flex-col items-center gap-1 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] p-2 text-center"
              >
                <Icon className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden />
                <span className="text-[10px] text-[var(--issm-muted)]">{name}</span>
              </div>
            );
          })}
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Premium filters"
        description="Reusable Prompt 04 filter primitives (synthetic demo only)."
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <AdmissionsFilterSearch
            value={searchDemo}
            onChange={setSearchDemo}
            placeholder="Search sample…"
            aria-label="Design system search sample"
          />
          <AdmissionsFilterTrigger
            count={employeeDemo.length + (dateDemo.preset !== "LAST_30_DAYS" ? 1 : 0)}
            open={filtersOpen}
            onClick={() => setFiltersOpen(true)}
          />
        </div>
        <AdmissionsFilterChips
          className="mt-3"
          countLabel="Filters"
          chips={[
            ...(employeeDemo.length
              ? [{ id: "emp", label: `${employeeDemo.length} Employees`, onRemove: () => setEmployeeDemo([]) }]
              : []),
            ...(dateDemo.preset !== "LAST_30_DAYS"
              ? [
                  {
                    id: "date",
                    label: `Date: ${dateDemo.preset}`,
                    onRemove: () => setDateDemo({ preset: "LAST_30_DAYS", from: "", to: "" }),
                  },
                ]
              : []),
          ]}
        />
      </AdmissionsSectionCard>

      <AdmissionsFilterPanel
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter sample"
        description="Prompt 04 filter ecosystem — no live query wiring."
        desktopVariant="drawer"
        onReset={() => {
          setEmployeeDemo([]);
          setDateDemo({ preset: "LAST_30_DAYS", from: "", to: "" });
        }}
        onApply={() => setFiltersOpen(false)}
      >
        <AdmissionsFilterSection title="Criteria">
          <AdmissionsFilterSelect
            id="ds-filter-status"
            label="Status"
            value="ALL"
            onChange={() => undefined}
            options={[
              { value: "NEW", label: "New" },
              { value: "QUALIFIED", label: "Qualified" },
            ]}
            emptyValue="ALL"
            placeholder="All"
          />
          <AdmissionsFilterMultiSelect
            id="ds-filter-employees"
            label="Employees"
            values={employeeDemo}
            onChange={setEmployeeDemo}
            options={[
              { value: "1", label: "Priya N." },
              { value: "2", label: "Arjun K." },
              { value: "3", label: "Meera S." },
            ]}
            searchPlaceholder="Search employees…"
          />
          <AdmissionsFilterDateRange
            id="ds-filter-date"
            label="Date range"
            value={dateDemo}
            onChange={setDateDemo}
            presets={["TODAY", "LAST_7_DAYS", "LAST_30_DAYS", "THIS_MONTH", "CUSTOM"]}
            presetLabels={{
              TODAY: "Today",
              LAST_7_DAYS: "Last 7 Days",
              LAST_30_DAYS: "Last 30 Days",
              THIS_MONTH: "This Month",
              CUSTOM: "Custom Range",
            }}
          />
        </AdmissionsFilterSection>
      </AdmissionsFilterPanel>
    </div>
  );
}
