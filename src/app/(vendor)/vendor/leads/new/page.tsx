import { VendorSubmitLeadForm } from "@/components/vendor-portal/submit-lead-form";

export default function VendorSubmitLeadPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="m-0 text-2xl font-bold">Add Lead</h1>
        <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
          Submit one candidate. You will receive a receipt after processing.
        </p>
      </div>
      <VendorSubmitLeadForm />
    </div>
  );
}
