import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintAdmissionLetterButton } from "@/components/admissions/print-admission-letter-button";
import { Button } from "@/components/ui/button";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getAdmissionConfirmation } from "@/server/services/admissions/admission-confirmations";

export const dynamic = "force-dynamic";

export default async function AdmissionsConfirmationLetterPage({
  params,
}: {
  params: Promise<{ confirmationId: string }>;
}) {
  await guardAdmissionsStaffRoute();
  const { confirmationId } = await params;

  if (!isPublicSupabaseConfigured()) {
    notFound();
  }

  let detail: Awaited<ReturnType<typeof getAdmissionConfirmation>>;
  try {
    detail = await getAdmissionConfirmation(confirmationId);
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  return (
    <div className="min-h-screen bg-[var(--issm-bg,#f5f5f5)]">
      <div className="no-print sticky top-0 z-10 flex flex-wrap gap-2 border-b border-[var(--issm-border)] bg-white px-4 py-3">
        <Button asChild variant="outline">
          <Link href={`/admissions/confirmed/${detail.confirmation.id}`}>
            Back to confirmation
          </Link>
        </Button>
        <PrintAdmissionLetterButton />
      </div>
      <article
        className="mx-auto my-6 max-w-3xl bg-white p-6 shadow-sm print:my-0 print:max-w-none print:shadow-none"
        dangerouslySetInnerHTML={{
          __html: detail.letterHtml || "<p>No confirmation letter available.</p>",
        }}
      />
      <style>{`
        @media print {
          .no-print { display: none !important; }
        }
      `}</style>
    </div>
  );
}
