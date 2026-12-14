"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, ExternalLink, FileSpreadsheet, Printer } from "lucide-react";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import type { AcademicsDeskSubnavItem } from "@/components/academics/desk/academics-desk-subnav";
import { academicsDeskSelectClass } from "@/components/academics/desk/academics-desk-filter-bar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import type {
  AcademicReportCategoryKey,
  AcademicReportsHubData,
} from "@/server/services/academics/reports-hub";

export function AcademicReportsHub({ data }: { data: AcademicReportsHubData }) {
  const [programmeId, setProgrammeId] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const basePath = data.roleScope === "ADMIN" ? "/academics/admin" : "/academics/coordinator";

  const subnavItems: AcademicsDeskSubnavItem[] = [
    {
      kind: "link",
      href: `${basePath}/reports`,
      label: "Reports Hub",
      exact: true,
    },
    {
      kind: "link",
      href: `${basePath}/assessments/reports`,
      label: "Assessment Reports",
    },
    {
      kind: "link",
      href: `${basePath}/marks/reports`,
      label: "Marks Reports",
    },
  ];

  const filteredBatches = useMemo(() => {
    return data.filters.batches.filter((batch) => {
      if (programmeId && batch.programmeId !== programmeId) return false;
      if (academicYearId && batch.academicYearId !== academicYearId) return false;
      return true;
    });
  }, [data.filters.batches, programmeId, academicYearId]);

  const filteredSemesters = useMemo(() => {
    return data.filters.semesters.filter((sem) => {
      if (programmeId && sem.programmeId !== programmeId) return false;
      return true;
    });
  }, [data.filters.semesters, programmeId]);

  const filteredSections = useMemo(() => {
    return data.filters.sections.filter((sec) => {
      if (programmeId && sec.programmeId && sec.programmeId !== programmeId) return false;
      if (academicYearId && sec.academicYearId && sec.academicYearId !== academicYearId) return false;
      if (batchId && sec.batchId !== batchId) return false;
      if (semesterId && sec.semesterId !== semesterId) return false;
      return true;
    });
  }, [data.filters.sections, programmeId, academicYearId, batchId, semesterId]);

  function buildExportUrl(category: AcademicReportCategoryKey, format: "csv" | "excel") {
    const params = new URLSearchParams();
    params.set("category", category);
    params.set("format", format);
    if (programmeId) params.set("programmeId", programmeId);
    if (academicYearId) params.set("academicYearId", academicYearId);
    if (batchId) params.set("batchId", batchId);
    if (semesterId) params.set("semesterId", semesterId);
    if (sectionId) params.set("sectionId", sectionId);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    return `/api/academics/reports/export?${params.toString()}`;
  }

  async function handleDownload(category: AcademicReportCategoryKey, format: "csv" | "excel") {
    const opKey = `${category}:${format}`;
    setExportingKey(opKey);
    setExportError(null);
    try {
      const response = await fetch(buildExportUrl(category, format), {
        method: "GET",
        credentials: "same-origin",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || "Report export failed.");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? `academics-${category}.${format === "excel" ? "xls" : "csv"}`;
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Report export failed.");
    } finally {
      setExportingKey(null);
    }
  }

  function resetFilters() {
    setProgrammeId("");
    setAcademicYearId("");
    setBatchId("");
    setSemesterId("");
    setSectionId("");
    setDateFrom("");
    setDateTo("");
  }

  return (
    <AcademicsDeskPageChrome
      title="Academic Reports"
      backFallbackHref={basePath}
      subnavItems={subnavItems}
      subnavAriaLabel="Academic reports"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--issm-muted)]">
          <p className="m-0">
            Authorized academic reports for{" "}
            <strong className="font-semibold text-[var(--issm-ink)]">
              {data.filters.campusName ?? "your authorized campus scope"}
            </strong>
            . Generated {formatDisplayDate(new Date())}.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.print()}
            className="print:hidden"
          >
            <Printer className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Print / Save PDF
          </Button>
        </div>

        {data.loadError ? (
          <div
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {data.loadError}
          </div>
        ) : null}

        {exportError ? (
          <div
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {exportError}
          </div>
        ) : null}

        <Card className="print:hidden">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">Report Filters</CardTitle>
            <CardDescription className="text-xs">
              Filter exported datasets by academic hierarchy and date range. All exports enforce your
              campus and role authorization.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--issm-muted)]">Programme</span>
                <select
                  aria-label="Programme"
                  className={academicsDeskSelectClass}
                  value={programmeId}
                  onChange={(e) => {
                    setProgrammeId(e.target.value);
                    setBatchId("");
                    setSemesterId("");
                    setSectionId("");
                  }}
                >
                  <option value="">All programmes</option>
                  {data.filters.programmes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--issm-muted)]">Academic Year</span>
                <select
                  aria-label="Academic Year"
                  className={academicsDeskSelectClass}
                  value={academicYearId}
                  onChange={(e) => {
                    setAcademicYearId(e.target.value);
                    setBatchId("");
                    setSectionId("");
                  }}
                >
                  <option value="">All academic years</option>
                  {data.filters.academicYears.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--issm-muted)]">Batch</span>
                <select
                  aria-label="Batch"
                  className={academicsDeskSelectClass}
                  value={batchId}
                  onChange={(e) => {
                    setBatchId(e.target.value);
                    setSectionId("");
                  }}
                >
                  <option value="">All batches</option>
                  {filteredBatches.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--issm-muted)]">Semester</span>
                <select
                  aria-label="Semester"
                  className={academicsDeskSelectClass}
                  value={semesterId}
                  onChange={(e) => {
                    setSemesterId(e.target.value);
                    setSectionId("");
                  }}
                >
                  <option value="">All semesters</option>
                  {filteredSemesters.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--issm-muted)]">Section</span>
                <select
                  aria-label="Section"
                  className={academicsDeskSelectClass}
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                >
                  <option value="">All sections</option>
                  {filteredSections.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--issm-muted)]">From Date</span>
                <Input
                  type="date"
                  aria-label="From Date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="h-9 text-xs"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--issm-muted)]">To Date</span>
                <Input
                  type="date"
                  aria-label="To Date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="h-9 text-xs"
                />
              </label>

              <div className="flex items-end">
                <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                  Reset Filters
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.categories.map((category) => (
            <Card key={category.key} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-sm font-semibold">{category.title}</CardTitle>
                  <span
                    className={
                      category.status === "AVAILABLE"
                        ? "inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                        : category.status === "PARTIAL"
                          ? "inline-flex shrink-0 items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
                          : "inline-flex shrink-0 items-center rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-700"
                    }
                  >
                    {category.count !== null ? `${category.count} records` : category.status}
                  </span>
                </div>
                <CardDescription className="text-xs">{category.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-1">
                {category.statusNote ? (
                  <p className="m-0 rounded border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900">
                    {category.statusNote}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                  <Button asChild variant="outline" size="sm">
                    <Link href={category.detailHref}>
                      <ExternalLink className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      {category.detailLabel}
                    </Link>
                  </Button>
                  {category.secondaryHref && category.secondaryLabel ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={category.secondaryHref}>{category.secondaryLabel}</Link>
                    </Button>
                  ) : null}
                </div>

                {category.supportsExport ? (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--issm-border)] pt-2 print:hidden">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={exportingKey === `${category.key}:csv`}
                      disabled={exportingKey !== null}
                      onClick={() => handleDownload(category.key, "csv")}
                    >
                      <Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      CSV
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={exportingKey === `${category.key}:excel`}
                      disabled={exportingKey !== null}
                      onClick={() => handleDownload(category.key, "excel")}
                    >
                      <FileSpreadsheet className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      Excel
                    </Button>
                  </div>
                ) : (
                  <p className="m-0 text-xs text-[var(--issm-muted)]">
                    Export unavailable for this category.
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </AcademicsDeskPageChrome>
  );
}
