"use client";

import { useState, useTransition } from "react";
import { useFormElementDirty } from "@/components/drafts/use-form-element-dirty";
import { updateVendorSelfProfileAction } from "@/server/actions/vendor-portal-profile";

export function VendorProfileForm({
  vendor,
  signedInAs,
  loginEmail,
}: {
  vendor: {
    name: string;
    code: string;
    company_name: string | null;
    website: string | null;
    primary_contact_name: string | null;
    mobile: string | null;
    contact_email: string | null;
    status: string;
  };
  signedInAs: string;
  loginEmail: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirtyForm = useFormElementDirty(true);

  return (
    <form
      className="rounded-xl border border-[#d7e0ea] bg-white p-5 space-y-4"
      {...dirtyForm.formProps}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(async () => {
          setMessage(null);
          setError(null);
          const result = await updateVendorSelfProfileAction(fd);
          if (!result.ok) {
            setError(result.message ?? "Unable to update profile.");
            return;
          }
          dirtyForm.clearDirty();
          setMessage(result.message ?? "Profile updated.");
        });
      }}
    >
      <ReadOnly label="Vendor Name" value={vendor.name} />
      <ReadOnly label="Vendor code" value={vendor.code} />
      <ReadOnly label="Status" value={vendor.status} />
      <ReadOnly label="Login email" value={loginEmail} hint="Change login email via a secure dedicated flow." />
      <ReadOnly label="Signed in as" value={signedInAs} />

      <label className="block text-xs font-semibold">
        Company / Organization
        <input
          name="companyName"
          defaultValue={vendor.company_name ?? ""}
          className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
        />
      </label>
      <label className="block text-xs font-semibold">
        Website
        <input
          name="website"
          type="url"
          defaultValue={vendor.website ?? ""}
          placeholder="https://"
          className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
        />
      </label>
      <label className="block text-xs font-semibold">
        Primary Contact Name
        <input
          name="primaryContactName"
          required
          defaultValue={vendor.primary_contact_name ?? ""}
          className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
        />
      </label>
      <label className="block text-xs font-semibold">
        Mobile
        <input
          name="mobile"
          required
          defaultValue={vendor.mobile ?? ""}
          className="mt-1 h-9 w-full rounded-md border border-[#d7e0ea] px-2 text-sm font-normal"
        />
      </label>
      <ReadOnly label="Contact email" value={vendor.contact_email} hint="Visible for reference. Login email changes use a secure dedicated flow." />

      {error ? <p className="m-0 text-sm text-red-700">{error}</p> : null}
      {message ? <p className="m-0 text-sm text-emerald-700">{message}</p> : null}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-[var(--issm-navy)] px-3 py-2 text-xs font-semibold text-white"
      >
        {pending ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}

function ReadOnly({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | null | undefined;
  hint?: string;
}) {
  return (
    <div>
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 text-sm font-medium">{value?.trim() ? value : "—"}</p>
      {hint ? <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">{hint}</p> : null}
    </div>
  );
}
