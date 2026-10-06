"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { AssignmentForm } from "@/components/academic-mapping/placement-form";
import { Button } from "@/components/ui/button";

type Option = { id: string; label: string; programmeId?: string; batchId?: string; semesterId?: string };

export function MappingCreateDialog({
  options,
}: {
  options: {
    faculty: Option[];
    programmes: Option[];
    batches: Array<Option & { programmeId: string }>;
    semesters: Array<Option & { programmeId: string }>;
    sections: Array<Option & { batchId: string; semesterId: string }>;
    subjects: Option[];
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onSaved(event: Event) {
      const detail = (event as CustomEvent<{ ok?: boolean }>).detail;
      if (detail?.ok) {
        setOpen(false);
        router.refresh();
      }
    }
    window.addEventListener("issm:mapping-assignment-saved", onSaved);
    return () => window.removeEventListener("issm:mapping-assignment-saved", onSaved);
  }, [open, router]);

  return (
    <>
      <div className="flex justify-end">
        <Button size="compact" type="button" onClick={() => setOpen(true)}>
          Add Mapping
        </Button>
      </div>
      {open ? (
        <AcademicDialog
          title="Create mapping"
          size="workspace"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button type="button" size="compact" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" form="assignment-form">
                Create
              </Button>
            </>
          }
        >
          <AssignmentForm options={options} formId="assignment-form" hideSubmit />
        </AcademicDialog>
      ) : null}
    </>
  );
}
