"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { archiveProvenDummyProgrammesAction } from "@/server/actions/academic-masters";

export function ArchiveDummyProgrammesButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
      <p className="text-[13px] text-[var(--issm-muted)]">
        Client review cleanup: archive proven development programmes (for example TEST_PROGRAMME_*,
        DEVTEST, AAA) when they have no active dependents. MBA and PGPM are never archived by this
        action.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="compact"
          variant="secondary"
          disabled={pending}
          onClick={() => {
            startTransition(async () => {
              const next = await archiveProvenDummyProgrammesAction();
              setMessage(next.message);
              if (next.ok) router.refresh();
            });
          }}
        >
          {pending ? "Cleaning..." : "Archive development programmes"}
        </Button>
        {message ? <p className="text-[12px] text-[var(--issm-ink)]">{message}</p> : null}
      </div>
    </div>
  );
}
