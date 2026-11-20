"use client";

import type { ReactNode } from "react";
import { IssmConfirmProvider } from "@/components/feedback/issm-confirm-provider";
import { IssmToastProvider } from "@/components/feedback/issm-toast";

/** App-wide toast + confirmation shell. Mount once under authenticated layouts. */
export function IssmFeedbackProvider({ children }: { children: ReactNode }) {
  return (
    <IssmToastProvider>
      <IssmConfirmProvider>{children}</IssmConfirmProvider>
    </IssmToastProvider>
  );
}
