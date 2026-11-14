"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { AssignmentForm } from "@/components/academic-mapping/placement-form";
import { Button } from "@/components/ui/button";
import type { CampusFacultyOption } from "@/types/academic-campus-setup";

type Option = {
  id: string;
  label: string;
  programmeId?: string;
  batchId?: string;
  semesterId?: string | null;
};
type BatchOption = Option & { programmeId: string; academicYearId?: string | null };
type SectionOption = Option & {
  batchId: string;
  semesterId: string;
  academicYearId?: string | null;
};

export function MappingCreateDialog({
  options,
  canManageClassTeacher = false,
  campusFaculty = [],
  primaryActionLabel = "Add Assignment",
}: {
  options: {
    faculty: Option[];
    programmes: Option[];
    academicYears?: Option[];
    batches: BatchOption[];
    semesters: Array<Option & { programmeId: string; sequenceNo?: number }>;
    sections: SectionOption[];
    subjects: Array<Option & { programmeId?: string; semesterId?: string | null }>;
  };
  canManageClassTeacher?: boolean;
  campusFaculty?: CampusFacultyOption[];
  /** Coordinator subject-only create uses a clearer CTA than Admin dual-mode Add. */
  primaryActionLabel?: string;
}) {
  // Class Teacher assignment remains in historical data / TWICE_DAILY runtime only.
  void canManageClassTeacher;
  void campusFaculty;

  const router = useRouter();
  const toast = useAcademicToast();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onSaved(event: Event) {
      const detail = (event as CustomEvent<{ ok?: boolean }>).detail;
      if (detail?.ok) {
        setOpen(false);
        router.refresh();
        toast.success("Subject faculty assignment saved.");
      }
    }
    window.addEventListener("issm:mapping-assignment-saved", onSaved);
    return () => window.removeEventListener("issm:mapping-assignment-saved", onSaved);
  }, [open, router, toast]);

  return (
    <>
      <Button type="button" size="compact" onClick={() => setOpen(true)}>
        {primaryActionLabel}
      </Button>
      {open ? (
        <AcademicDialog
          title="Assign subject faculty"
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
