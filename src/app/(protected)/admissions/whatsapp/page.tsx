import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { WhatsAppInboxWorkspace } from "@/components/admissions/whatsapp/whatsapp-inbox-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { isWhatsAppInboxScope } from "@/lib/admissions/communications/whatsapp-inbox-policy";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import {
  getWhatsAppInboxThread,
  listWhatsAppInbox,
  listWhatsAppTemplatesForInbox,
} from "@/server/services/admissions/communications/whatsapp-inbox";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsWhatsAppInboxPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  // Native ISSM inbox is Lead Ops optional tooling — not the counsellor sales path.
  if (!ctx.canManageLeadOps) {
    return (
      <>
        <ShellPageChrome
          pageTitle="WhatsApp inbox"
          pageSubtitle="Lead Ops optional Cloud API inbox"
        />
        <div className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-6 text-sm text-[var(--issm-muted)]">
          <p className="m-0 font-medium text-[var(--issm-ink)]">
            WhatsApp inbox is restricted to Admissions Lead Ops.
          </p>
          <p className="mt-2 m-0">
            For student chats, open WhatsApp from the Lead Desk or Lead Profile (external
            WhatsApp). Automated institutional messages are managed under Automation.
          </p>
        </div>
      </>
    );
  }

  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const scopeRaw = String(first(params.scope) ?? "MY").toUpperCase();
  const scope = isWhatsAppInboxScope(scopeRaw) ? scopeRaw : "MY";
  const search = String(first(params.q) ?? "");
  const page = Number(first(params.page) ?? "1") || 1;
  const selectedId = String(first(params.c) ?? "").trim() || null;

  let loadError: string | undefined;
  let threadError: string | undefined;
  let list = {
    items: [] as Awaited<ReturnType<typeof listWhatsAppInbox>>["items"],
    total: 0,
    page,
    pageSize: 25,
    scope: scope as Awaited<ReturnType<typeof listWhatsAppInbox>>["scope"],
  };
  let thread: Awaited<ReturnType<typeof getWhatsAppInboxThread>> | null = null;
  let templates: Awaited<ReturnType<typeof listWhatsAppTemplatesForInbox>> = [];
  let staffOptions: Array<{ id: string; label: string }> = [];

  if (configured) {
    try {
      const [inbox, tmpl, staff] = await Promise.all([
        listWhatsAppInbox({ scope, search, page, pageSize: 25 }),
        listWhatsAppTemplatesForInbox().catch(() => []),
        ctx.canManageLeadOps
          ? listAssignableLeadStaff()
          : Promise.resolve([]),
      ]);
      list = inbox;
      templates = tmpl;
      staffOptions = staff.map((s) => ({
        id: s.id,
        label: s.full_name || s.email,
      }));
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "WhatsApp conversations could not be loaded.";
    }

    if (selectedId) {
      try {
        thread = await getWhatsAppInboxThread(selectedId);
      } catch (error) {
        threadError = isAppError(error)
          ? error.safeMessage
          : "Conversation could not be loaded.";
      }
    }
  } else {
    loadError = "Database is not configured.";
  }

  return (
    <>
      <ShellPageChrome
        pageTitle="WhatsApp inbox"
        pageSubtitle="Optional Lead Ops Cloud API inbox — not personal counsellor WhatsApp"
      />
      <WhatsAppInboxWorkspace
        items={list.items}
        total={list.total}
        page={list.page}
        pageSize={list.pageSize}
        scope={list.scope}
        search={search}
        selectedId={selectedId}
        thread={thread}
        threadError={threadError}
        loadError={loadError}
        templates={templates}
        staffOptions={staffOptions}
        canManageLeadOps={ctx.canManageLeadOps}
        canManageLeads={ctx.canManageLeads}
      />
    </>
  );
}
