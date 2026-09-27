import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  ADMISSION_OFFER_STATUS_LABELS,
  ADMISSIONS_STAFF_ROLE_LABELS,
} from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getOffer } from "@/server/services/admissions/offers";

export const dynamic = "force-dynamic";

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function AdmissionsOfferDetailPage({
  params,
}: {
  params: Promise<{ offerId: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const { offerId } = await params;
  const configured = isPublicSupabaseConfigured();

  if (!configured) {
    notFound();
  }

  let detail: Awaited<ReturnType<typeof getOffer>>;
  try {
    detail = await getOffer(offerId);
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  const { offer, events, letterHtml } = detail;

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title={offer.offer_number}
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent={
        offer.status === "DRAFT"
          ? "offers-draft"
          : offer.status === "ISSUED"
            ? "offers-issued"
            : offer.status === "ACCEPTED"
              ? "offers-accepted"
              : offer.status === "DECLINED"
                ? "offers-declined"
                : "offers"
      }
      module="ADMISSIONS"
      pageSubtitle={`${ADMISSION_OFFER_STATUS_LABELS[offer.status]} · Version ${offer.version}`}
      breadcrumbs={[
        { label: "Offers", href: "/admissions/offers" },
        { label: offer.offer_number },
      ]}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/admissions/offers">Back to offers</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/admissions/applications/${offer.application_id}`}>
              View application
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/admissions/offers/${offer.id}/letter`}>Printable letter</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{offer.offer_number}</CardTitle>
            <CardDescription>
              {ADMISSION_OFFER_STATUS_LABELS[offer.status]} · Version {offer.version}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm md:grid-cols-2">
            <p>
              <span className="font-semibold">Applicant:</span>{" "}
              {offer.applicant_name || offer.snapshot_applicant_name || "—"}
            </p>
            <p>
              <span className="font-semibold">Application:</span>{" "}
              {offer.application_number || offer.snapshot_application_number || "—"}
            </p>
            <p>
              <span className="font-semibold">Programme:</span>{" "}
              {offer.programme_name || offer.snapshot_programme_name || "—"}
            </p>
            <p>
              <span className="font-semibold">Valid until:</span>{" "}
              {formatDateTime(offer.valid_until)}
            </p>
            <p>
              <span className="font-semibold">Issued:</span> {formatDateTime(offer.issued_at)}
            </p>
            <p>
              <span className="font-semibold">Accepted:</span>{" "}
              {formatDateTime(offer.accepted_at)}
            </p>
            <p className="md:col-span-2">
              <span className="font-semibold">Conditions:</span>{" "}
              {offer.conditions_text || "—"}
            </p>
            <p className="md:col-span-2">
              <span className="font-semibold">Instructions:</span>{" "}
              {offer.instructions_text || "—"}
            </p>
            {offer.decline_reason ? (
              <p className="md:col-span-2">
                <span className="font-semibold">Decline reason:</span> {offer.decline_reason}
              </p>
            ) : null}
            {offer.withdrawal_reason ? (
              <p className="md:col-span-2">
                <span className="font-semibold">Withdrawal reason:</span>{" "}
                {offer.withdrawal_reason}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Letter preview</CardTitle>
            <CardDescription>Durable letter HTML stored with the offer.</CardDescription>
          </CardHeader>
          <CardContent>
            <iframe
              title="Offer letter preview"
              srcDoc={letterHtml}
              className="min-h-[28rem] w-full rounded border border-[var(--issm-border)] bg-white"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>History</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {events.map((event) => (
                <li key={event.id} className="border-b border-[var(--issm-border)] pb-2">
                  <p className="font-medium">
                    {event.event_type.replaceAll("_", " ")}
                    {event.from_status || event.to_status
                      ? ` · ${event.from_status ?? "—"} → ${event.to_status ?? "—"}`
                      : ""}
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {formatDateTime(event.performed_at)}
                    {event.reason ? ` · ${event.reason}` : ""}
                  </p>
                </li>
              ))}
              {events.length === 0 ? (
                <li className="text-[var(--issm-muted)]">No events recorded.</li>
              ) : null}
            </ul>
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}
