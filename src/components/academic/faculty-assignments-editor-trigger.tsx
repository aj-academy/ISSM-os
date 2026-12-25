"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FacultyAssignmentsEditorModal } from "@/components/academic/faculty-assignments-editor-modal";
import { Button } from "@/components/ui/button";

export function FacultyAssignmentsEditorTrigger({
  facultyId,
  facultyName,
}: {
  facultyId: string;
  facultyName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        size="compact"
        data-action="EDIT_ASSIGNMENTS"
        onClick={() => setOpen(true)}
      >
        Edit Assignments
      </Button>
      {open ? (
        <FacultyAssignmentsEditorModal
          facultyId={facultyId}
          initialName={facultyName}
          onClose={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}
