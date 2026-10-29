import { notFound } from "next/navigation";
import { IssmLogo } from "@/components/shared/issm-logo";
import { PublicAdmissionForm } from "@/components/admissions/public-admission-form";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getPublicFormBySlug } from "@/server/services/admissions/application-forms";

export const dynamic = "force-dynamic";

export default async function PublicAdmissionFormPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isPublicSupabaseConfigured()) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg items-center px-4 py-10">
        <div className="w-full rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-semibold text-neutral-900">Form unavailable</h1>
          <p className="mt-2 text-sm text-neutral-600">This form cannot be loaded right now.</p>
        </div>
      </main>
    );
  }

  const form = await getPublicFormBySlug(slug);
  if (!form) notFound();

  return (
    <main className="relative min-h-screen min-w-0 overflow-x-hidden bg-[#faf7f8]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[linear-gradient(135deg,#e81848_0%,#c4123c_42%,#7a0f2c_100%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-40 h-40 bg-gradient-to-b from-transparent to-[#faf7f8]"
      />

      <div className="relative mx-auto w-full max-w-xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="mb-6 text-center text-white sm:mb-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/95 p-2 shadow-lg shadow-black/10">
            <IssmLogo variant="sidebar" className="h-10 w-auto" />
          </div>
          <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/80">
            ISSM College OS
          </p>
          <h1 className="mt-2 text-balance text-3xl font-bold tracking-tight sm:text-4xl">
            {form.form.title}
          </h1>
          {form.form.description ? (
            <p className="mx-auto mt-3 max-w-md text-pretty text-sm leading-relaxed text-white/90">
              {form.form.description}
            </p>
          ) : (
            <p className="mx-auto mt-3 max-w-md text-sm text-white/85">
              Please complete the application form below.
            </p>
          )}
        </header>

        <section className="rounded-2xl border border-[#efd5dc] bg-white p-4 shadow-[0_18px_50px_-28px_rgba(122,15,44,0.55)] sm:p-6">
          <PublicAdmissionForm slug={slug} questions={form.questions} formType={form.form.form_type} />
        </section>

        <p className="mt-6 text-center text-[11px] text-[#8a5a67]">
          Your information is used only for admissions processing.
        </p>
      </div>
    </main>
  );
}
