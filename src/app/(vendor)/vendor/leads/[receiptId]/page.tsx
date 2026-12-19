import Link from "next/link";
import { notFound } from "next/navigation";
import { getVendorPortalLeadDetail } from "@/server/services/admissions/vendor-portal/list-leads";
import { VENDOR_PORTAL_SAFE_STATUS_LABELS } from "@/types/vendor-portal";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";


export default async function VendorLeadDetailPage({
  params,
}: {
  params: Promise<{ receiptId: string }>;
}) {
  const { receiptId } = await params;
  const detail = await getVendorPortalLeadDetail(receiptId);
  if (!detail) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/vendor/leads" className="text-xs font-semibold no-underline text-[var(--issm-muted)]">
        ← Back to My Leads
      </Link>
      <div>
        <h1 className="m-0 text-2xl font-bold">{detail.candidateName}</h1>
        <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
          Receipt {detail.receiptCode ?? "—"} · {VENDOR_PORTAL_SAFE_STATUS_LABELS[detail.vendorStatus]}
        </p>
      </div>

      <section className="grid gap-3 rounded-xl border border-[#d7e0ea] bg-white p-5 sm:grid-cols-2">
        <Field label="Mobile" value={detail.maskedMobile} />
        <Field label="Email" value={detail.email} />
        <Field label="Programme" value={detail.programmeLabel} />
        <Field label="Vendor reference" value={detail.vendorReference} />
        <Field label="Submitted" value={formatDisplayDateTime(detail.submittedAt)} />
        <Field label="Acknowledgement" value={detail.acknowledgementStatus} />
        <Field label="Application" value={detail.applicationStatus} />
        <Field label="Admission" value={detail.admissionStatus} />
        <Field label="City" value={detail.city} />
        <Field label="State" value={detail.state} />
      </section>

      <section className="rounded-xl border border-[#d7e0ea] bg-white p-5">
        <h2 className="m-0 text-sm font-bold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
          Status timeline
        </h2>
        <ol className="mt-3 space-y-3">
          {detail.timeline.map((item, index) => (
            <li key={`${item.at}-${index}`} className="text-sm">
              <div className="font-semibold">{item.label}</div>
              <div className="text-xs text-[var(--issm-muted)]">
                {formatDisplayDateTime(item.at)}
                {item.status ? ` · ${VENDOR_PORTAL_SAFE_STATUS_LABELS[item.status]}` : ""}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 text-sm font-medium">{value?.trim() ? value : "—"}</p>
    </div>
  );
}
