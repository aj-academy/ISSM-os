"use client";

import type { ReactNode } from "react";
import { AdmissionsModal } from "./modal";
import { Button } from "@/components/ui/button";

/**
 * Common Admissions alert dialog — sharp chrome, single acknowledge action.
 * Use for validation / duplicate notices (not destructive confirms).
 */
export function AdmissionsAlertDialog({
  open,
  onClose,
  title,
  description,
  acknowledgeLabel = "OK",
  children,
  size = "sm",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  acknowledgeLabel?: string;
  children?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  return (
    <AdmissionsModal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size={size}
      elevated
      footer={
        <Button
          type="button"
          size="sm"
          className="min-w-[5.5rem] rounded-[2px]"
          onClick={onClose}
        >
          {acknowledgeLabel}
        </Button>
      }
    >
      {children}
    </AdmissionsModal>
  );
}
