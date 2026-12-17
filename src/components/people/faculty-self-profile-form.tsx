"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, X } from "lucide-react";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { ConfirmSubmitButton } from "@/components/feedback/confirm-submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  clampIndianMobileDigits,
  validateProfilePhoneInput,
} from "@/lib/academic/profile-phone";
import { updateOwnFacultyProfileAction } from "@/server/actions/faculty";

function toDigits(raw: string | null | undefined): string {
  const check = validateProfilePhoneInput(raw);
  return check.ok && check.displayDigits
    ? check.displayDigits
    : clampIndianMobileDigits(raw ?? "");
}

export function FacultySelfProfileForm({
  initialFullName,
  initialPhone,
  initialAlternatePhone,
  initialPersonalEmail,
  initialAddress,
  initialQualifications,
  initialSpecialization,
}: {
  initialFullName: string;
  initialPhone: string | null;
  initialAlternatePhone?: string | null;
  initialPersonalEmail?: string | null;
  initialAddress?: string | null;
  initialQualifications?: string | null;
  initialSpecialization?: string | null;
}) {
  const router = useRouter();
  const toast = useAcademicToast();

  const [saved, setSaved] = useState({
    fullName: initialFullName,
    phone: initialPhone ?? "",
    alternatePhone: initialAlternatePhone ?? "",
    personalEmail: initialPersonalEmail ?? "",
    address: initialAddress ?? "",
    qualifications: initialQualifications ?? "",
    specialization: initialSpecialization ?? "",
  });

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(saved.fullName);
  const [phoneDigits, setPhoneDigits] = useState(() => toDigits(saved.phone));
  const [alternateDigits, setAlternateDigits] = useState(() => toDigits(saved.alternatePhone));
  const [personalEmail, setPersonalEmail] = useState(saved.personalEmail);
  const [address, setAddress] = useState(saved.address);
  const [qualifications, setQualifications] = useState(saved.qualifications);
  const [specialization, setSpecialization] = useState(saved.specialization);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  function startEdit() {
    setFullName(saved.fullName);
    setPhoneDigits(toDigits(saved.phone));
    setAlternateDigits(toDigits(saved.alternatePhone));
    setPersonalEmail(saved.personalEmail);
    setAddress(saved.address);
    setQualifications(saved.qualifications);
    setSpecialization(saved.specialization);
    setClientErrors({});
    setEditing(true);
  }

  function cancelEdit() {
    setClientErrors({});
    setEditing(false);
  }

  const [result, action, pending] = useActionState(
    async (
      _prev: { ok: boolean; message: string; fieldErrors?: Record<string, string> } | null,
      formData: FormData,
    ) => {
      const nextErrors: Record<string, string> = {};
      if (String(formData.get("fullName") ?? "").trim().length < 2) {
        nextErrors.fullName = "Enter your display name.";
      }
      const primaryCheck = validateProfilePhoneInput(String(formData.get("phone") ?? ""), {
        required: true,
        fieldLabel: "Contact phone",
      });
      if (!primaryCheck.ok) {
        nextErrors.phone = primaryCheck.message;
      }
      const altCheck = validateProfilePhoneInput(String(formData.get("alternatePhone") ?? ""), {
        fieldLabel: "Alternate phone",
      });
      if (!altCheck.ok) {
        nextErrors.alternatePhone = altCheck.message;
      }
      if (Object.keys(nextErrors).length > 0) {
        setClientErrors(nextErrors);
        return {
          ok: false,
          message: "Please correct the highlighted fields.",
          fieldErrors: nextErrors,
        };
      }
      setClientErrors({});

      const next = await updateOwnFacultyProfileAction(formData);
      if (next.ok) {
        setSaved({
          fullName: String(formData.get("fullName") ?? "").trim(),
          phone: primaryCheck.ok && primaryCheck.value ? primaryCheck.value : phoneDigits,
          alternatePhone: altCheck.ok && altCheck.value ? altCheck.value : "",
          personalEmail: String(formData.get("personalEmail") ?? "").trim(),
          address: String(formData.get("address") ?? "").trim(),
          qualifications: String(formData.get("qualifications") ?? "").trim(),
          specialization: String(formData.get("specialization") ?? "").trim(),
        });
        setEditing(false);
        toast.success("Profile updated successfully.");
        router.refresh();
      } else {
        toast.error(
          academicFeedbackMessage(next.message, "Unable to save changes. Please try again."),
        );
      }
      return next;
    },
    null,
  );

  const fieldErrors = { ...(result?.fieldErrors ?? {}), ...clientErrors };

  return (
    <Card data-profile-state={editing ? "editing" : "ready"}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-[var(--issm-line)] p-4">
        <div>
          <CardTitle className="text-[15px] font-semibold text-[var(--issm-ink)]">
            Personal &amp; Contact Information
          </CardTitle>
          <p className="mt-0.5 text-[12px] text-[var(--issm-muted)]">
            You may update your personal contact and academic bio fields. Institutional ID, email,
            department, designation, role, and campus remain admin-managed.
          </p>
        </div>
        {!editing ? (
          <Button
            type="button"
            size="compact"
            variant="outline"
            data-profile-action="edit"
            onClick={startEdit}
          >
            <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Edit Profile
          </Button>
        ) : (
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pending}
            data-profile-action="cancel"
            onClick={cancelEdit}
          >
            <X className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Cancel
          </Button>
        )}
      </CardHeader>

      <CardContent className="p-4">
        {!editing ? (
          <dl className="grid gap-4 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-[12px] text-[var(--issm-muted)]">Display name</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">{saved.fullName || "—"}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--issm-muted)]">Contact phone</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">{saved.phone || "—"}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--issm-muted)]">Alternate phone</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">
                {saved.alternatePhone || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--issm-muted)]">Personal email</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">
                {saved.personalEmail || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--issm-muted)]">Qualifications</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">
                {saved.qualifications || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--issm-muted)]">Specialization</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">
                {saved.specialization || "—"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[12px] text-[var(--issm-muted)]">Address</dt>
              <dd className="mt-0.5 font-medium text-[var(--issm-ink)]">{saved.address || "—"}</dd>
            </div>
          </dl>
        ) : (
          <form data-issm-confirm="update" action={action} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-[13px]">
                <span className="mb-1 block font-medium text-[var(--issm-muted)]">Display name</span>
                <input
                  name="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
                  autoComplete="name"
                  required
                />
                {fieldErrors.fullName ? (
                  <span className="mt-1 block text-[12px] text-destructive">
                    {fieldErrors.fullName}
                  </span>
                ) : null}
              </label>

              <label className="block text-[13px]">
                <span className="mb-1 block font-medium text-[var(--issm-muted)]">
                  Contact phone (10-digit Indian mobile)
                </span>
                <input
                  name="phone"
                  value={phoneDigits}
                  onChange={(e) => setPhoneDigits(clampIndianMobileDigits(e.target.value))}
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[6-9][0-9]{9}"
                  placeholder="9876543210"
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
                  autoComplete="tel"
                  required
                />
                {fieldErrors.phone ? (
                  <span className="mt-1 block text-[12px] text-destructive">
                    {fieldErrors.phone}
                  </span>
                ) : null}
              </label>

              <label className="block text-[13px]">
                <span className="mb-1 block font-medium text-[var(--issm-muted)]">
                  Alternate phone (optional)
                </span>
                <input
                  name="alternatePhone"
                  value={alternateDigits}
                  onChange={(e) => setAlternateDigits(clampIndianMobileDigits(e.target.value))}
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="Optional 10-digit mobile"
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
                  autoComplete="tel"
                />
                {fieldErrors.alternatePhone ? (
                  <span className="mt-1 block text-[12px] text-destructive">
                    {fieldErrors.alternatePhone}
                  </span>
                ) : null}
              </label>

              <label className="block text-[13px]">
                <span className="mb-1 block font-medium text-[var(--issm-muted)]">
                  Personal email (optional)
                </span>
                <input
                  name="personalEmail"
                  type="email"
                  value={personalEmail}
                  onChange={(e) => setPersonalEmail(e.target.value)}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
                  autoComplete="email"
                />
                {fieldErrors.personalEmail ? (
                  <span className="mt-1 block text-[12px] text-destructive">
                    {fieldErrors.personalEmail}
                  </span>
                ) : null}
              </label>

              <label className="block text-[13px]">
                <span className="mb-1 block font-medium text-[var(--issm-muted)]">
                  Qualifications (optional)
                </span>
                <textarea
                  name="qualifications"
                  value={qualifications}
                  onChange={(e) => setQualifications(e.target.value)}
                  rows={2}
                  className="w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]"
                />
                {fieldErrors.qualifications ? (
                  <span className="mt-1 block text-[12px] text-destructive">
                    {fieldErrors.qualifications}
                  </span>
                ) : null}
              </label>

              <label className="block text-[13px]">
                <span className="mb-1 block font-medium text-[var(--issm-muted)]">
                  Specialization (optional)
                </span>
                <input
                  name="specialization"
                  value={specialization}
                  onChange={(e) => setSpecialization(e.target.value)}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
                />
                {fieldErrors.specialization ? (
                  <span className="mt-1 block text-[12px] text-destructive">
                    {fieldErrors.specialization}
                  </span>
                ) : null}
              </label>

              <label className="block text-[13px] sm:col-span-2">
                <span className="mb-1 block font-medium text-[var(--issm-muted)]">
                  Address (optional)
                </span>
                <textarea
                  name="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  rows={2}
                  className="w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]"
                />
                {fieldErrors.address ? (
                  <span className="mt-1 block text-[12px] text-destructive">
                    {fieldErrors.address}
                  </span>
                ) : null}
              </label>
            </div>

            {result && !result.ok ? (
              <p role="alert" className="text-[13px] text-destructive">
                {result.message}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] pt-3">
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={cancelEdit}
              >
                Cancel
              </Button>
              <ConfirmSubmitButton action="SAVE" pending={pending} size="compact">
                Save Changes
              </ConfirmSubmitButton>
            </div>
          </form>
        )}

        {!editing && result?.ok ? (
          <p role="status" className="mt-3 text-[13px] font-medium text-emerald-700">
            {result.message}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
