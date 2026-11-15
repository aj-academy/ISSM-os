"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PlacementManualEmailComposer } from "@/components/placement/placement-manual-email-composer";

export function PlacementCompanyEmailButton({
  employerId,
  companyName,
  suggestedTo,
}: {
  employerId: string;
  companyName: string;
  suggestedTo?: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Custom email
      </Button>
      <PlacementManualEmailComposer
        open={open}
        onClose={() => setOpen(false)}
        recordLabel={companyName}
        suggestedTo={suggestedTo}
        employerId={employerId}
        canWriteCustom
      />
    </>
  );
}
