import { StudentApplyWorkspace } from "@/components/admissions/student-apply-workspace";
import { IssmLogo } from "@/components/shared/issm-logo";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getStudentApplicationByToken } from "@/server/services/admissions/student-application";

export const dynamic = "force-dynamic";

export default async function StudentApplyPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!isPublicSupabaseConfigured()) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-2xl font-semibold">Application unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">Please try again later.</p>
      </main>
    );
  }

  let invitationEmail: string | null = null;
  let offeringId: string | null = null;
  let session: Awaited<ReturnType<typeof getStudentApplicationByToken>>["session"] = null;
  let invalid = false;
  try {
    const loaded = await getStudentApplicationByToken(token);
    invitationEmail = loaded.invitation.email;
    offeringId = loaded.invitation.offeringId;
    session = loaded.session;
  } catch {
    invalid = true;
  }

  return (
    <main className="min-h-screen min-w-0 overflow-x-hidden bg-background">
      <div className="mx-auto max-w-2xl px-4 py-10">
        <IssmLogo variant="login" className="mb-6 max-w-[220px]" />
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Complete your application</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Secure student application. Your progress can be saved as a draft before final submit.
        </p>
        {invalid ? (
          <div className="mt-8 rounded-lg border p-6">
            <h2 className="text-lg font-medium">Invitation not valid</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              This link may have expired or been revoked. Contact Admissions for a new invitation.
            </p>
          </div>
        ) : (
          <div className="mt-8">
            <StudentApplyWorkspace
              token={token}
              invitationEmail={invitationEmail}
              offeringId={offeringId}
              initialSession={
                session
                  ? {
                      applicationId: session.applicationId,
                      applicationNumber: session.applicationNumber,
                      status: session.status,
                      readOnly: session.readOnly,
                    }
                  : null
              }
            />
          </div>
        )}
      </div>
    </main>
  );
}
