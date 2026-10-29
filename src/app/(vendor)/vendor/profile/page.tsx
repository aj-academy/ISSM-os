import { requireVendorPortalUser } from "@/server/authz/vendor-portal";

export default async function VendorProfilePage() {
  const ctx = await requireVendorPortalUser();
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <h1 className="m-0 text-2xl font-bold">Profile</h1>
        <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
          Your vendor organisation details.
        </p>
      </div>
      <section className="rounded-xl border border-[#d7e0ea] bg-white p-5 space-y-3">
        <Row label="Organisation" value={ctx.vendor.name} />
        <Row label="Vendor code" value={ctx.vendor.code} />
        <Row label="Contact email" value={ctx.vendor.contact_email} />
        <Row label="Status" value={ctx.vendor.status} />
        <Row label="Signed in as" value={ctx.session.user.full_name} />
        <Row label="Login email" value={ctx.session.user.email} />
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 text-sm font-medium">{value?.trim() ? value : "—"}</p>
    </div>
  );
}
