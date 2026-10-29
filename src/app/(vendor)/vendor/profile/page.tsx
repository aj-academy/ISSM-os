import { VendorProfileForm } from "@/components/vendor/vendor-profile-form";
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
      <VendorProfileForm
        vendor={{
          name: ctx.vendor.name,
          code: ctx.vendor.code,
          company_name: ctx.vendor.company_name,
          website: ctx.vendor.website,
          primary_contact_name: ctx.vendor.primary_contact_name,
          mobile: ctx.vendor.mobile,
          contact_email: ctx.vendor.contact_email,
          status: ctx.vendor.status,
        }}
        signedInAs={ctx.session.user.full_name}
        loginEmail={ctx.session.user.email}
      />
    </div>
  );
}
