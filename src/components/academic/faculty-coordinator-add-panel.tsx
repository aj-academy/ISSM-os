"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  assignFacultyCoordinatorAction,
  provisionFacultyCoordinatorAction,
} from "@/server/actions/academic-mapping";

type Candidate = { id: string; full_name: string; email: string };

export function FacultyCoordinatorAddPanel({ candidates }: { candidates: Candidate[] }) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"existing" | "invite">("invite");
  const [userId, setUserId] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setError(null);
    setUserId("");
    setFullName("");
    setEmail("");
    setPhone("");
    setMode("invite");
  }

  async function submit() {
    if (pending) return;
    if (mode === "existing" && !userId) {
      setError("Select a person.");
      return;
    }
    if (mode !== "existing" && (fullName.trim().length < 2 || !email.trim().includes("@"))) {
      setError("Enter a name and email address.");
      return;
    }
    const accepted = await ask("SAVE", {
      title: "Add Faculty Coordinator?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    startTransition(async () => {
      setError(null);
      const result =
        mode === "existing"
          ? await assignFacultyCoordinatorAction(userId)
          : await provisionFacultyCoordinatorAction({
              fullName,
              email,
              phone: phone || null,
            });
      if (!result.ok) {
        const message = academicFeedbackMessage(result.message, "Unable to add Faculty Coordinator. Please try again.");
        setError(message);
        toast.error(message);
        return;
      }
      toast.success("Faculty Coordinator added successfully.");
      close();
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" size="compact" onClick={() => setOpen(true)}>
        Add Faculty Coordinator
      </Button>

      {open ? (
        <AcademicsLargeModal
          title="Add Faculty Coordinator"
          subtitle="Academics Admin team management — role is fixed"
          onClose={close}
          error={error}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" disabled={pending} onClick={close}>
                Cancel
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={
                  pending ||
                  (mode === "existing" ? !userId : !fullName.trim() || !email.trim())
                }
                onClick={submit}
               loading={pending} loadingLabel="Saving...">
                Create
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <div className="flex gap-2">
              <Button
                type="button"
                size="row"
                variant={mode === "invite" ? "default" : "outline"}
                onClick={() => setMode("invite")}
              >
                Invite new
              </Button>
              <Button
                type="button"
                size="row"
                variant={mode === "existing" ? "default" : "outline"}
                onClick={() => setMode("existing")}
              >
                Existing user
              </Button>
            </div>
            <p>
              <span className="text-muted-foreground">Role:</span> Faculty Coordinator
            </p>
            <p className="text-muted-foreground">
              After creation, assign programme/section access below. Faculty accounts are managed
              under Faculty — not here. Campus is assigned automatically from your campus.
            </p>
            {mode === "existing" ? (
              <label className="block">
                <span className="mb-1 block text-muted-foreground">
                  User <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                </span>
                <select
                  value={userId}
                  onChange={(event) => setUserId(event.target.value)}
                  className="h-10 w-full cursor-pointer rounded-[10px] border border-input bg-white px-3 text-sm"
                >
                  <option value="">Choose an active user</option>
                  {candidates.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.full_name} — {row.email}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Name <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                  </span>
                  <Input value={fullName} onChange={(event) => setFullName(event.target.value)} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Email <span className="text-[var(--issm-danger)]" aria-hidden>*</span>
                  </span>
                  <Input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">Mobile (optional)</span>
                  <Input value={phone} onChange={(event) => setPhone(event.target.value)} />
                </label>
              </>
            )}
          </div>
        </AcademicsLargeModal>
      ) : null}
    </>
  );
}
