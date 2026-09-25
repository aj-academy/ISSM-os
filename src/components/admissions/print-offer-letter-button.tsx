"use client";

import { Button } from "@/components/ui/button";

export function PrintOfferLetterButton() {
  return (
    <Button type="button" variant="outline" onClick={() => window.print()}>
      Print
    </Button>
  );
}
