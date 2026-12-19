import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { telHref, whatsappHref } from "@/lib/admissions/lead-contact-hrefs";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("admissions premium Lead Desk", () => {
  const workspace = read("src/components/admissions/leads-workspace.tsx");
  const contacts = read("src/components/admissions/lead-list-contact-actions.tsx");

  it("keeps Prompt 04 filter integration", () => {
    expect(workspace).toContain("AdmissionsLeadsFilterPanel");
    expect(workspace).toContain("LeadDeskDataTable");
    expect(workspace).toContain("LeadDeskSubnav");
    expect(workspace).toContain("AdmissionsFilterTrigger");
    expect(workspace).toContain("filtersOpen");
    expect(workspace).toContain("fetchLeadDeskDrawerClient");
    expect(workspace).toContain("closeDesk");
    expect(workspace).toContain("Paint Overview instantly from the visible list row");
    expect(workspace).toContain("liveLeads.find((row) => row.id === leadId)");
    expect(workspace).toContain("LeadDeskDateRangeBar");
    const drawer = read("src/components/admissions/ui/drawer.tsx");
    expect(drawer).toContain("cursor-pointer");
    expect(drawer).toContain("hover:bg-[var(--issm-brand-soft)]");
    expect(drawer).toContain("active:bg-[var(--issm-brand)]");
    expect(drawer).toContain("active:text-white");
    expect(workspace).toContain("queueOptions={quickQueues}");
    expect(workspace).toContain("filtersSlot=");
    expect(workspace).toContain('data-testid="lead-desk-queue-badges"');
    expect(workspace).not.toContain("AdmissionsFilterChips");
    expect(workspace).not.toContain("DataTable search and page size are in the table toolbar below");
    const dateBar = read("src/components/admissions/lead-desk-date-range-bar.tsx");
    expect(dateBar).toContain('label="Queue"');
    expect(dateBar).toContain('label="Quick"');
    expect(dateBar).toContain('label="Start date"');
    expect(dateBar).toContain('label="End date"');
    expect(dateBar).toContain("AdmissionsDatePicker");
    expect(dateBar).toContain("LEAD_DESK_QUICK_DATE_PRESETS");
    expect(dateBar).toContain("rounded-[2px]");
    expect(dateBar).toContain("FIELD_LABEL_GREY");
    expect(dateBar).toContain("bg-white");
    expect(dateBar).toContain("filtersSlot");
    expect(dateBar).toContain("min-[480px]:grid-cols-2");
    expect(dateBar).not.toContain('type="date"');
    expect(read("src/app/api/admissions/leads/desk/route.ts")).toContain(
      "loadLeadWorkspaceDeskData",
    );
    const deskService = read("src/server/services/admissions/lead-workspace-desk.ts");
    expect(deskService).toContain("includeApplicationLifecycle");
    expect(deskService).toContain("getLead(leadId)");
    expect(deskService).toContain("listLeadFollowups(leadId)");
    expect(deskService).toMatch(/Promise\.all\(\[[\s\S]*getLead\(leadId\)/);
    const picker = read("src/components/admissions/ui/date-picker.tsx");
    expect(picker).toContain('captionLayout="dropdown"');
    expect(picker).toContain("years_dropdown");
    expect(picker).toContain("h-10");
  });

  it("exposes Lead Desk subnav destinations", () => {
    const subnav = read("src/components/admissions/lead-desk-subnav.tsx");
    expect(subnav).toContain('aria-label="Lead Desk"');
    expect(subnav).toContain("Add Lead");
    expect(subnav).toContain("List Leads");
    expect(subnav).toContain("Inactive Leads");
    expect(subnav).toContain("Import leads");
    expect(subnav).toContain("My works");
    expect(subnav).toContain("/admissions/leads/inactive");
    expect(subnav).toContain("/admissions/imports");
    expect(subnav).toContain("/admissions/work");
    expect(subnav).toContain("|");
    expect(subnav).toContain("font-bold");
    expect(subnav).toContain("#111827");
    expect(subnav).toContain("#c93656");
    expect(subnav).toContain("activeClass");
    expect(subnav).not.toContain("@/components/ui/button");
    expect(workspace.indexOf("LeadDeskSubnav")).toBeLessThan(
      workspace.indexOf('title="Lead Desk"'),
    );
    expect(workspace).toContain("Back To previous page");
    expect(workspace).toContain("text-[var(--issm-ink)]");
    expect(workspace).toContain("[&_svg]:text-[#c93656]");
    expect(workspace).toContain("[&_h1]:text-center");
    expect(workspace).toContain("[&_h1]:text-[#111827]");
    expect(workspace).toContain("[&_h1]:font-bold");
    expect(workspace).toContain("actions={");
    expect(workspace).not.toContain("Calls / Activities");
    expect(workspace).not.toContain("leading={<AdmissionsBackButton");
  });

  it("wires Lead Desk IssmDataTable chrome (page size, search, sort, entries)", () => {
    const deskTable = read("src/components/admissions/lead-desk-data-table.tsx");
    const deskConfig = read("src/lib/admissions/lead-desk-table.ts");
    expect(deskConfig).toContain("LEAD_DESK_DEFAULT_PAGE_SIZE");
    expect(deskConfig).toContain("= 50");
    expect(deskConfig).toContain("[10, 20, 50, 100, 200]");
    expect(workspace).toContain("fetchLeadDeskPageClient");
    expect(workspace).toContain("AbortController");
    expect(workspace).toContain("afterCreatedAt");
    expect(read("src/lib/admissions/lead-desk-page-client.ts")).toContain(
      "/api/admissions/leads/desk-page",
    );
    expect(deskConfig).toContain("resolveLeadDeskListTotal");
    expect(deskTable).toContain('mode="server"');
    expect(deskTable).toContain("columnSort={false}");
    expect(deskTable).not.toContain("pageLocalSort");
    expect(deskTable).toContain("toolbarEnd");
    expect(deskTable).toContain("leadingBeforeSno");
    expect(deskTable).not.toContain('key: "__select"');
    expect(read("src/components/datatable/issm-data-table.tsx")).toContain("leadingBeforeSno");
    expect(deskTable).toContain("lead-desk-select-all");
    expect(deskTable).toContain("lead-desk-select-count-input");
    expect(deskTable).toContain("onSelectByCount");
    expect(deskTable).toContain("lead-desk-select-limit-dialog");
    expect(deskTable).toContain("This date range has only");
    expect(workspace).toContain("chunkSize = 200");
    expect(workspace).toContain("selectByCount");
    expect(workspace).toContain("lead-desk-mobile-select");
    expect(workspace).toContain("applyMobileSelectCount");
    expect(workspace).toContain("LeadDeleteDialog");
    const deleteDialog = read("src/components/admissions/lead-delete-dialog.tsx");
    expect(deleteDialog).toContain("will be removed from");
    expect(deleteDialog).toContain("recoverable deletion");
    expect(deskTable).toContain("preserveDataOnLoading");
    expect(deskTable).toContain("noMatchMessage");
    expect(deskTable).toContain("pageSizeOptions={LEAD_DESK_PAGE_SIZES}");
    expect(deskTable).toContain("onServerQueryChange");
    expect(workspace).toContain("onDeskTableQueryChange");
    expect(workspace).toContain("goToDeskPage");
    expect(workspace).toContain("loadDeskPage");
    expect(workspace).toContain("applyDeskGo");
    expect(workspace).toContain("fetchLeadDeskPageClient");
    expect(workspace).toContain("replaceState");
    expect(workspace).toContain("onGo={applyDeskGo}");
    expect(workspace).toContain("showPending: true");
    const deskPageRoute = read("src/app/api/admissions/leads/desk-page/route.ts");
    expect(deskPageRoute).toContain("listLeads");
    expect(deskPageRoute).toContain("NO_STORE_HEADERS");
    const migration = read(
      "supabase/migrations/20261130183000_lead_desk_created_id_keyset_index.sql",
    );
    expect(migration).toContain("admission_leads_inst_created_id_idx");
    expect(workspace).toContain("deskListTotal");
    expect(workspace).toContain("resolveLeadDeskListTotal");
    expect(workspace).toContain("LeadDeskQueueCountsSyncProvider");
    expect(workspace).toContain("effectiveQueueCounts");
    const cards = read("src/components/admissions/lead-queue-cards.tsx");
    expect(cards).toContain("LeadDeskQueueCountsPublisher");
    expect(cards).toContain("rounded-[2px]");
    expect(cards).toContain("badgeToneClass");
    expect(cards).toContain("badgeIdleClass");
    expect(cards).toContain("issm-brand-soft");
    expect(cards).toContain("issm-brand-dark");
    expect(cards).toContain("badgeFilledPink");
    expect(cards).toContain("badgeActivePink");
    expect(cards).not.toContain('from "next/link"');
    expect(cards).toContain("onQueueSelect");
    expect(cards).toContain("cursor-pointer");
    expect(cards).toContain("filtersActive");
    expect(cards).toContain("lead-queue-filtered-badge");
    expect(workspace).toContain("onQueueSelect={selectQueueBadge}");
    expect(workspace).toContain("filtersActive={hasExtraLeadFilters}");
    expect(workspace).toContain("queueBadgeFilterKey");
    expect(workspace).toContain("countsOnly: true");
    expect(workspace).not.toContain('aria-label="Quick lead filters"');
    expect(workspace).toContain("LeadDeskDateRangeBar");
    expect(workspace).toContain("LAST_30_DAYS");
    const dateBar = read("src/components/admissions/lead-desk-date-range-bar.tsx");
    expect(dateBar).toContain("Start");
    expect(dateBar).toContain("Quick");
    expect(dateBar).toContain("End");
    expect(dateBar).toContain("Go");
    expect(dateBar).toContain('testId = "lead-desk-date-range"');
    expect(dateBar).toContain("data-testid={testId}");
    const listPage = read("src/app/(protected)/admissions/leads/page.tsx");
    // Managers keep Last 30 Days; assignees default to ALL so older assigned leads show.
    expect(listPage).toContain('canManageLeadOps ? "LAST_30_DAYS" : "ALL"');
    expect(listPage).toContain("skipAttribution: true");
    expect(listPage).toContain("skipCount: true");
    expect(listPage).toContain("bootstrapClient");
    expect(listPage).not.toContain("query.page + 1");
    expect(workspace).toContain("prefetchDeskPage");
    expect(listPage).toContain("desk-bootstrap");
    expect(listPage).toContain("AdmissionsRoutePending");
    expect(listPage).not.toContain("LeadsWorkspaceSkeleton");
    expect(listPage).not.toContain("animate-pulse");
    expect(workspace).toContain("AdmissionsLoadingState");
    expect(workspace).toContain("Loading leads…");
    expect(read("src/app/(protected)/admissions/leads/loading.tsx")).toContain(
      "AdmissionsRoutePending",
    );
    expect(read("src/app/(protected)/admissions/leads/loading.tsx")).not.toContain(
      "AdmissionsPageSkeleton",
    );
    expect(listPage).not.toContain("needsSsrList");
    expect(listPage).not.toContain("LeadDeskDeferredStream");
    expect(workspace).toContain("LeadDeskDeferredSyncProvider");
    expect(workspace).toContain("fetchLeadDeskBootstrapClient");
    expect(workspace).toContain("shellBootstrapDoneRef");
    expect(workspace).toContain("bootstrapClient");
    expect(workspace).toContain("warmPage2");
    expect(workspace).toContain("ssrRowsReady");
    expect(workspace).toContain("Progressive client bootstrap");
    expect(workspace).toContain("skipCount: true");
    expect(workspace).toContain("skipList: true");
    expect(workspace).toContain("page1Promise");
    expect(workspace).toContain("page2Promise");
    expect(workspace).toContain("meta-only");
    expect(workspace).toContain("Fire page 2 as soon as page 1 is on screen");
    const bootstrapRoute = read(
      "src/app/api/admissions/leads/desk-bootstrap/route.ts",
    );
    expect(bootstrapRoute).toContain("countLeadQueues");
    expect(bootstrapRoute).toContain("listLeads");
    expect(bootstrapRoute).toContain("skipList");
    expect(bootstrapRoute).toContain("filters: listFields");
    const leadsService = read("src/server/services/admissions/leads.ts");
    expect(leadsService).toContain("applyLeadDeskQueueBadgeFilterPlan");
    expect(leadsService).toContain("buildLeadDeskQueueBadgeFilterPlan");
    expect(read("src/lib/admissions/lead-desk-page-client.ts")).toContain(
      "/api/admissions/leads/desk-bootstrap",
    );
    const deferredSync = read("src/components/admissions/lead-desk-deferred-sync.tsx");
    expect(deferredSync).toContain("LeadDeskListTotalPublisher");
    expect(deferredSync).toContain("LeadDeskCataloguesPublisher");
    const sharedTable = read("src/components/datatable/issm-data-table.tsx");
    expect(sharedTable).toContain("preserveDataOnLoading");
    expect(sharedTable).toContain("issm-datatable__refetch-overlay");
  });

  it("uses direct tel: calling with copy fallback and does not route Call to #lead-calls", () => {
    expect(contacts).toContain("tel:");
    expect(contacts).toContain('"PHONE"');
    expect(contacts).toContain("Copy");
    expect(contacts).toMatch(/does not mark the call completed|opens phone dialer/i);
    // Contact actions remain for Lead Dashboard / composers; Lead Desk Actions are Dashboard/Convert/Delete.
    expect(workspace).toContain("LeadDeskRowActions");
    expect(workspace).not.toContain("LeadListContactActions");
    expect(workspace).not.toContain('href={`/admissions/leads/${lead.id}#lead-calls`}');
  });

  it("preserves WhatsApp and email open logging without fake send", () => {
    expect(contacts).toContain("whatsappHref");
    expect(contacts).toContain("mailto:");
    expect(contacts).toContain("WHATSAPP");
    expect(contacts).toContain("EMAIL");
    expect(contacts).toContain("onWhatsAppCompose");
    expect(contacts).not.toMatch(/Send WhatsApp message|Message sent/i);
    expect(whatsappHref("+91 98765 43210")).toContain("wa.me");
  });

  it("ships dedicated mobile cards with Dashboard/Convert/Delete actions", () => {
    expect(workspace).toContain("LeadDeskRowActions");
    expect(workspace).toContain('tab: "journey"');
    expect(workspace).toContain("min-[1025px]:hidden");
    expect(workspace).toContain("Next follow-up:");
  });

  it("formats tel and WhatsApp hrefs safely", () => {
    expect(telHref("+91 98765 43210")).toBe("tel:+919876543210");
    expect(telHref("")).toBeNull();
    expect(whatsappHref("+91 98765 43210")).toBe("https://wa.me/919876543210");
    expect(whatsappHref("9876543210")).toBe("https://wa.me/919876543210");
    expect(whatsappHref("+91 98765 43210", "Hi")).toBe("https://wa.me/919876543210?text=Hi");
    expect(whatsappHref("abc")).toBeNull();
  });

  it("documents the audit", () => {
    const audit = read("docs/admissions/PROMPT_06_LEAD_DESK_AUDIT.md");
    expect(audit).toContain("REDESIGN");
    expect(audit).toContain("tel:");
    expect(audit).toContain("DEFER");
  });
});
