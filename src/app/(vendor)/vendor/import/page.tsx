import { VendorImportForm } from "@/components/vendor-portal/import-form";
import { buildVendorBulkTemplateCsv } from "@/server/services/admissions/vendor-portal/bulk-import";

export default function VendorImportPage() {
  const template = buildVendorBulkTemplateCsv();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="m-0 text-2xl font-bold">Bulk Upload</h1>
        <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
          Upload many leads at once. Source and ownership are set from your vendor account.
        </p>
      </div>
      <a
        className="inline-block text-sm font-semibold text-[var(--issm-brand-dark)]"
        href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}
        download="vendor-lead-template.csv"
      >
        Download sample template
      </a>
      <VendorImportForm />
    </div>
  );
}
