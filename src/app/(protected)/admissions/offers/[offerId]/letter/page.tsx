import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintOfferLetterButton } from "@/components/admissions/print-offer-letter-button";
import { Button } from "@/components/ui/button";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getOffer } from "@/server/services/admissions/offers";

export const dynamic = "force-dynamic";

export default async function AdmissionsOfferLetterPage({
  params,
}: {
  params: Promise<{ offerId: string }>;
}) {
  await guardAdmissionsStaffRoute();
  const { offerId } = await params;

  if (!isPublicSupabaseConfigured()) {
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

  return (
    <div className="min-h-screen bg-[var(--issm-bg,#f5f5f5)]">
      <div className="no-print sticky top-0 z-10 flex flex-wrap gap-2 border-b border-[var(--issm-border)] bg-white px-4 py-3">
        <Button asChild variant="outline">
          <Link href={`/admissions/offers/${detail.offer.id}`}>Back to offer</Link>
        </Button>
        <PrintOfferLetterButton />
      </div>
      <article
        className="mx-auto my-6 max-w-3xl bg-white p-6 shadow-sm print:my-0 print:max-w-none print:shadow-none"
        dangerouslySetInnerHTML={{ __html: detail.letterHtml }}
      />
      <style>{`
        @media print {
          .no-print { display: none !important; }
        }
      `}</style>
    </div>
  );
}
