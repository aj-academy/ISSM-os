import type { Metadata } from "next";
import { DocumentUploadPortal } from "@/components/admissions/document-upload-portal";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import type { DocumentPortalView } from "@/lib/admissions/document-upload-portal";
import { resolveDocumentPortalByToken } from "@/server/services/admissions/document-upload-portal";

export const dynamic = "force-dynamic";

// The URL carries a bearer token: keep it out of indexes and referrers.
export const metadata: Metadata = {
  title: "Upload your documents",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen min-w-0 overflow-x-hidden bg-background">
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-10">{children}</div>
    </main>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <Shell>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        ISSM College OS
      </p>
      <div className="mt-6 rounded-lg border p-6" role="alert">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{body}</p>
      </div>
    </Shell>
  );
}

export default async function DocumentUploadPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!isPublicSupabaseConfigured()) {
    return <Notice title="Page unavailable" body="Please try again later." />;
  }

  let view: DocumentPortalView;
  try {
    view = await resolveDocumentPortalByToken(token);
  } catch (error) {
    if (isAppError(error) && error.code === "RATE_LIMITED") {
      return <Notice title="Please wait" body="Too many requests. Try again in a minute." />;
    }
    if (isAppError(error) && error.code === "NOT_FOUND") {
      return (
        <Notice
          title="Link not valid"
          body="This link may be incorrect or expired. Contact Admissions for a new link."
        />
      );
    }
    return <Notice title="Page unavailable" body="Something went wrong. Please try again shortly." />;
  }

  return (
    <Shell>
      <DocumentUploadPortal token={token} initialView={view} />
    </Shell>
  );
}
