"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { IssmLoader } from "@/components/ux/issm-loader";
import {
  formatRecipientExclusionReason,
  type RecipientExclusionReason,
  type RecipientSelectorChannel,
} from "@/lib/admissions/communications/recipient-selector-policy";
import { ADMISSION_LEAD_STATUS_LABELS, type AdmissionLeadStatus } from "@/types/admissions";

type Catalogue = {
  staff: Array<{ id: string; label: string }>;
  sources: Array<{ code: string; name: string }>;
  programmes: Array<{ id: string; label: string }>;
  campuses: Array<{ id: string; label: string }>;
  scopes: Array<{ id: string; label: string }>;
  statuses: string[];
};

type RecipientRow = {
  leadId: string;
  leadNumber: string;
  displayName: string;
  address: string | null;
  eligible: boolean;
  reason: string | null;
  status: string;
  source: string | null;
};

type CountSummary = {
  selected: number;
  eligible: number;
  excluded: number;
  invalid: number;
  duplicate: number;
  optedOut: number;
  noConsent: number;
  deleted: number;
  unauthorized: number;
};

const EMPTY_SUMMARY: CountSummary = {
  selected: 0,
  eligible: 0,
  excluded: 0,
  invalid: 0,
  duplicate: 0,
  optedOut: 0,
  noConsent: 0,
  deleted: 0,
  unauthorized: 0,
};

export function CampaignRecipientSelector({
  channel,
  onSelectionChange,
}: {
  channel: RecipientSelectorChannel;
  onSelectionChange?: (selection: {
    leadIds: string[];
    snapshotId: string | null;
    eligible: number;
    selected: number;
  }) => void;
}) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [source, setSource] = useState("ALL");
  const [vendor, setVendor] = useState("ALL");
  const [programmeId, setProgrammeId] = useState("");
  const [assignedToUserId, setAssignedToUserId] = useState("");
  const [assignment, setAssignment] = useState("ALL");
  const [campusId, setCampusId] = useState("");
  const [scopeId, setScopeId] = useState("");
  const [journey, setJourney] = useState("ALL");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [rows, setRows] = useState<RecipientRow[]>([]);
  const [total, setTotal] = useState(0);
  const [catalogues, setCatalogues] = useState<Catalogue | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [summary, setSummary] = useState<CountSummary>(EMPTY_SUMMARY);
  const [preview, setPreview] = useState<RecipientRow[]>([]);
  const [excluded, setExcluded] = useState<RecipientRow[]>([]);
  const [snapshotId, setSnapshotId] = useState<string | null>(null);
  const [evidenceNote, setEvidenceNote] = useState("");
  const [consentMessage, setConsentMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onSelectionChange?.({
      leadIds: selectedIds,
      snapshotId,
      eligible: summary.eligible,
      selected: summary.selected,
    });
  }, [onSelectionChange, selectedIds, snapshotId, summary.eligible, summary.selected]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const filters = useMemo(
    () => ({
      channel,
      page,
      pageSize,
      search: debouncedSearch,
      status,
      source,
      vendor,
      programmeId,
      assignedToUserId,
      assignment,
      campusId,
      scopeId,
      journey,
      createdFrom,
      createdTo,
    }),
    [
      channel,
      page,
      pageSize,
      debouncedSearch,
      status,
      source,
      vendor,
      programmeId,
      assignedToUserId,
      assignment,
      campusId,
      scopeId,
      journey,
      createdFrom,
      createdTo,
    ],
  );

  const postSelector = useCallback(async (body: Record<string, unknown>, signal?: AbortSignal) => {
    const response = await fetch("/api/admissions/communications/recipients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    const payload = (await response.json()) as Record<string, unknown>;
    if (!response.ok || payload.ok !== true) {
      throw new Error(
        typeof payload.message === "string" ? payload.message : "Unable to load CRM contacts.",
      );
    }
    return payload;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    postSelector({ action: "catalogues" }, controller.signal)
      .then((payload) => {
        if (payload.catalogues) setCatalogues(payload.catalogues as Catalogue);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Unable to load contact filters.");
      });
    return () => controller.abort();
  }, [postSelector]);

  useEffect(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    postSelector({ ...filters, action: "page" }, controller.signal)
      .then((payload) => {
        setRows((payload.rows as RecipientRow[]) ?? []);
        setTotal(Number(payload.total ?? 0));
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Unable to load CRM contacts.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, postSelector]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const pageIds = rows.map((row) => row.leadId);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedSet.has(id));

  async function refreshSelection(nextIds: string[], nextSnapshot?: string | null) {
    setBusy(true);
    setError(null);
    try {
      if (nextSnapshot) {
        const payload = await postSelector({ action: "revalidate", snapshotId: nextSnapshot });
        setSummary((payload.summary as CountSummary) ?? EMPTY_SUMMARY);
        setPreview((payload.preview as RecipientRow[]) ?? []);
        setExcluded(((payload.decisions as RecipientRow[]) ?? []).filter((row) => !row.eligible));
        setSnapshotId(nextSnapshot);
        return;
      }
      if (nextIds.length === 0) {
        setSummary(EMPTY_SUMMARY);
        setPreview([]);
        setExcluded([]);
        setSnapshotId(null);
        return;
      }
      const payload = await postSelector({ action: "evaluate", channel, leadIds: nextIds });
      setSummary((payload.summary as CountSummary) ?? EMPTY_SUMMARY);
      setPreview((payload.preview as RecipientRow[]) ?? []);
      setExcluded(((payload.decisions as RecipientRow[]) ?? []).filter((row) => !row.eligible));
      setSnapshotId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to evaluate the selection.");
    } finally {
      setBusy(false);
    }
  }

  function toggleLead(leadId: string) {
    const next = selectedSet.has(leadId)
      ? selectedIds.filter((id) => id !== leadId)
      : [...selectedIds, leadId];
    setSelectedIds(next);
    void refreshSelection(next);
  }

  function selectCurrentPage() {
    const next = Array.from(new Set([...selectedIds, ...pageIds]));
    setSelectedIds(next);
    void refreshSelection(next);
  }

  async function selectAllMatching() {
    setBusy(true);
    setError(null);
    try {
      const payload = await postSelector({ action: "snapshot", ...filters });
      setSummary((payload.summary as CountSummary) ?? EMPTY_SUMMARY);
      setPreview((payload.preview as RecipientRow[]) ?? []);
      setExcluded((payload.excludedPreview as RecipientRow[]) ?? []);
      setSnapshotId(typeof payload.snapshotId === "string" ? payload.snapshotId : null);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to select all matching contacts.");
    } finally {
      setBusy(false);
    }
  }

  function clearSelection() {
    setSelectedIds([]);
    setSnapshotId(null);
    setSummary(EMPTY_SUMMARY);
    setPreview([]);
    setExcluded([]);
    setConsentMessage(null);
  }

  async function recordVerifiedConsent() {
    setBusy(true);
    setError(null);
    setConsentMessage(null);
    try {
      const payload = await postSelector({
        action: "recordEmailConsent",
        leadIds: selectedIds,
        snapshotId,
        evidenceNote,
      });
      setSummary((payload.summary as CountSummary) ?? EMPTY_SUMMARY);
      setPreview((payload.preview as RecipientRow[]) ?? []);
      setExcluded(((payload.decisions as RecipientRow[]) ?? []).filter((row) => !row.eligible));
      setConsentMessage(
        `Recorded verified email consent for ${Number(payload.recorded ?? 0)} selected contact${Number(payload.recorded ?? 0) === 1 ? "" : "s"}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to record email consent.");
    } finally {
      setBusy(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <AdmissionsSectionCard
        title="CRM recipients"
        description="Select existing CRM contacts. Campaigns do not require an Excel export or import."
      >
        <AdmissionsFilterBar>
          <label className="grid min-w-[12rem] flex-1 gap-1 text-[11px] font-semibold text-[var(--issm-muted)]">
            Search
            <input
              value={search}
              onChange={(event) => {
                setPage(1);
                setSearch(event.target.value);
              }}
              placeholder="Name, email, mobile, lead number"
              className="h-8 rounded-md border border-[var(--issm-line)] bg-white px-2 text-[12px] text-[var(--issm-ink)]"
            />
          </label>
          <FilterSelect label="Status" value={status} onChange={(value) => { setPage(1); setStatus(value); }} options={[{ value: "ALL", label: "All statuses" }, ...(catalogues?.statuses ?? []).map((item) => ({ value: item, label: ADMISSION_LEAD_STATUS_LABELS[item as AdmissionLeadStatus] ?? item }))]} />
          <FilterSelect label="Programme" value={programmeId} onChange={(value) => { setPage(1); setProgrammeId(value); }} options={[{ value: "", label: "All programmes" }, ...(catalogues?.programmes ?? []).map((item) => ({ value: item.id, label: item.label }))]} />
          <FilterSelect label="Campus" value={campusId} onChange={(value) => { setPage(1); setCampusId(value); }} options={[{ value: "", label: "All campuses" }, ...(catalogues?.campuses ?? []).map((item) => ({ value: item.id, label: item.label }))]} />
          <FilterSelect label="Data scope" value={scopeId} onChange={(value) => { setPage(1); setScopeId(value); }} options={[{ value: "", label: "All visible scopes" }, ...(catalogues?.scopes ?? []).map((item) => ({ value: item.id, label: item.label }))]} />
          <FilterSelect label="Source" value={source} onChange={(value) => { setPage(1); setSource(value); }} options={[{ value: "ALL", label: "All sources" }, ...(catalogues?.sources ?? []).map((item) => ({ value: item.code, label: item.name }))]} />
          <FilterSelect label="Vendor" value={vendor} onChange={(value) => { setPage(1); setVendor(value); }} options={[{ value: "ALL", label: "All vendors" }, ...(catalogues?.sources ?? []).map((item) => ({ value: item.code, label: item.name }))]} />
          <FilterSelect label="Counsellor" value={assignedToUserId} onChange={(value) => { setPage(1); setAssignedToUserId(value); }} options={[{ value: "", label: "All counsellors" }, ...(catalogues?.staff ?? []).map((item) => ({ value: item.id, label: item.label }))]} />
          <FilterSelect label="Assignment" value={assignment} onChange={(value) => { setPage(1); setAssignment(value); }} options={[{ value: "ALL", label: "All assignments" }, { value: "MINE", label: "Assigned to me" }, { value: "ASSIGNED", label: "Assigned" }, { value: "UNASSIGNED", label: "Unassigned" }]} />
          <FilterSelect label="Application stage" value={journey} onChange={(value) => { setPage(1); setJourney(value); }} options={[{ value: "ALL", label: "All stages" }, { value: "NOT_APPLIED", label: "Not applied" }, { value: "HAS_APPLICATION", label: "Has application" }]} />
          <label className="grid gap-1 text-[11px] font-semibold text-[var(--issm-muted)]">
            Created from
            <input type="date" value={createdFrom} onChange={(event) => { setPage(1); setCreatedFrom(event.target.value); }} className="h-8 rounded-md border border-[var(--issm-line)] bg-white px-2 text-[12px]" />
          </label>
          <label className="grid gap-1 text-[11px] font-semibold text-[var(--issm-muted)]">
            Created to
            <input type="date" value={createdTo} onChange={(event) => { setPage(1); setCreatedTo(event.target.value); }} className="h-8 rounded-md border border-[var(--issm-line)] bg-white px-2 text-[12px]" />
          </label>
        </AdmissionsFilterBar>

        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" size="compact" variant="outline" onClick={selectCurrentPage} disabled={pageIds.length === 0 || busy}>
            Select current page
          </Button>
          <Button type="button" size="compact" variant="outline" onClick={() => void selectAllMatching()} loading={busy} loadingLabel="Selecting…">
            Select all matching
          </Button>
          <Button type="button" size="compact" variant="ghost" onClick={clearSelection} disabled={summary.selected === 0 && !snapshotId}>
            Clear selection
          </Button>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-4 xl:grid-cols-8">
          <CountChip label="Matching" value={total} />
          <CountChip label="Selected" value={summary.selected} />
          <CountChip label="Eligible" value={summary.eligible} />
          <CountChip label="Excluded" value={summary.excluded} />
          <CountChip label="Consent required" value={summary.noConsent} />
          <CountChip label="Opted out" value={summary.optedOut} />
          <CountChip label="Invalid" value={summary.invalid} />
          <CountChip label="Duplicate" value={summary.duplicate} />
        </dl>
        {summary.selected > 0 && summary.eligible === 0 ? (
          <p className="mt-2 m-0 text-[12px] text-[var(--issm-danger)]">
            No eligible recipients remain. Review the exclusion reasons below before sending.
          </p>
        ) : null}
        {snapshotId ? (
          <p className="mt-2 m-0 text-[12px] text-[var(--issm-muted)]">
            Large selection stored as a server snapshot. Eligibility is revalidated before send.
          </p>
        ) : null}
      </AdmissionsSectionCard>

      {error ? <AdmissionsErrorState title="Recipient selector" description={error} /> : null}

      {loading ? (
        <IssmLoader variant="table" label="Loading CRM contacts…" />
      ) : rows.length === 0 ? (
        <AdmissionsEmptyState title="No matching contacts" description="Adjust filters to find CRM leads." />
      ) : (
        <AdmissionsDataTable>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={() => {
                    if (allPageSelected) {
                      const next = selectedIds.filter((id) => !pageIds.includes(id));
                      setSelectedIds(next);
                      void refreshSelection(next, snapshotId);
                    } else {
                      selectCurrentPage();
                    }
                  }}
                  aria-label="Select current page"
                />
              </th>
              <th>Lead</th>
              <th>Name</th>
              <th>{channel === "EMAIL" ? "Email" : "Mobile"}</th>
              <th>Status</th>
              <th>Eligibility</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.leadId}>
                <td>
                  <input
                    type="checkbox"
                    checked={selectedSet.has(row.leadId)}
                    onChange={() => toggleLead(row.leadId)}
                    aria-label={`Select ${row.displayName}`}
                  />
                </td>
                <td>{row.leadNumber || "—"}</td>
                <td>{row.displayName}</td>
                <td>{row.address || "—"}</td>
                <td>{row.status}</td>
                <td>
                  {row.eligible
                    ? "Eligible"
                    : formatRecipientExclusionReason(
                        row.reason as RecipientExclusionReason | null,
                        channel,
                      )}
                </td>
              </tr>
            ))}
          </tbody>
        </AdmissionsDataTable>
      )}

      <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--issm-muted)]">
        <span>
          Page {page} of {totalPages}
        </span>
        <div className="flex gap-2">
          <Button type="button" size="compact" variant="outline" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
            Previous
          </Button>
          <Button type="button" size="compact" variant="outline" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>
            Next
          </Button>
        </div>
      </div>

      {preview.length > 0 ? (
        <AdmissionsSectionCard title="Recipient preview" description="Eligible contacts only. Addresses stay on this authorized screen.">
          <ul className="m-0 list-none space-y-1 p-0 text-[12px]">
            {preview.map((row) => (
              <li key={row.leadId}>
                {row.displayName} · {row.leadNumber} · {row.address}
              </li>
            ))}
          </ul>
        </AdmissionsSectionCard>
      ) : null}

      {excluded.length > 0 ? (
        <AdmissionsSectionCard
          title="Why contacts were excluded"
          description="Consent, opt-out, and duplicate checks stay in force. Nothing is sent to excluded contacts."
        >
          <ul className="m-0 list-none space-y-1 p-0 text-[12px]">
            {excluded.slice(0, 25).map((row) => (
              <li key={row.leadId}>
                {row.displayName} · {row.leadNumber} ·{" "}
                {formatRecipientExclusionReason(row.reason as RecipientExclusionReason | null, channel)}
              </li>
            ))}
          </ul>
        </AdmissionsSectionCard>
      ) : null}

      {channel === "EMAIL" && summary.noConsent > 0 ? (
        <AdmissionsSectionCard
          title="Record verified email consent"
          description="Use this only after the selected contacts have given marketing email consent. Opted-out contacts stay excluded."
        >
          <label className="grid gap-1 text-[12px] font-semibold text-[var(--issm-ink)]">
            Verification note
            <textarea
              value={evidenceNote}
              onChange={(event) => setEvidenceNote(event.target.value)}
              rows={3}
              placeholder="Example: Written consent collected on the enquiry form dated 25/12/26."
              className="rounded-md border border-[var(--issm-line)] px-2 py-1.5 text-[12px] font-normal"
            />
          </label>
          <div className="mt-3">
            <Button
              type="button"
              size="compact"
              loading={busy}
              disabled={evidenceNote.trim().length < 8 || (selectedIds.length === 0 && !snapshotId)}
              onClick={() => void recordVerifiedConsent()}
            >
              Record consent for selected contacts
            </Button>
          </div>
          {consentMessage ? <p className="mt-2 m-0 text-[12px] text-[var(--issm-ink)]">{consentMessage}</p> : null}
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="grid min-w-[9rem] gap-1 text-[11px] font-semibold text-[var(--issm-muted)]">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 rounded-md border border-[var(--issm-line)] bg-white px-2 text-[12px] text-[var(--issm-ink)]"
      >
        {options.map((option) => (
          <option key={`${label}-${option.value}`} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function CountChip({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2 py-1.5">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">{label}</dt>
      <dd className="m-0 text-sm font-semibold text-[var(--issm-ink)]">{value}</dd>
    </div>
  );
}
