"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AcademicManualEmailComposer } from "@/components/academic/academic-manual-email-composer";

export function AcademicStudentEmailButton({
  studentUserId,
  studentName,
  suggestedTo,
}: {
  studentUserId: string;
  studentName: string;
  suggestedTo: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Custom email
      </Button>
      <AcademicManualEmailComposer
        open={open}
        onClose={() => setOpen(false)}
        recordLabel={studentName}
        suggestedTo={suggestedTo}
        studentUserId={studentUserId}
        canWriteCustom
      />
    </>
  );
}
