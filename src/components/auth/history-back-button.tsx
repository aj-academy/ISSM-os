"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function HistoryBackButton({ label = "Back" }: { label?: string }) {
  const router = useRouter();
  return (
    <Button type="button" variant="outline" onClick={() => router.back()}>
      {label}
    </Button>
  );
}
