import { notFound } from "next/navigation";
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
      <main className="mx-auto min-h-screen max-w-lg px-4 py-10">
        <h1 className="text-2xl font-semibold">Form unavailable</h1>
        <p className="mt-2 text-sm text-neutral-600">This form cannot be loaded right now.</p>
      </main>
    );
  }

  const form = await getPublicFormBySlug(slug);
  if (!form) notFound();

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-50 to-white px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-lg">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">ISSM</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{form.form.title}</h1>
        {form.form.description ? (
          <p className="mt-2 text-sm leading-relaxed text-slate-600">{form.form.description}</p>
        ) : null}
        <div className="mt-8">
          <PublicAdmissionForm slug={slug} questions={form.questions} formType={form.form.form_type} />
        </div>
      </div>
    </main>
  );
}
