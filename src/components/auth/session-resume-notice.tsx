"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Shown when post-login resume could not restore the previous page
 * (lost permission, deleted record context, or unsafe next).
 */
export function SessionResumeNotice() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [dismissed, setDismissed] = useState(false);
  const shouldShow = !dismissed && searchParams.get("notice") === "resume-unavailable";

  if (!shouldShow) return null;

  function dismiss() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("notice");
    const query = params.toString();
    setDismissed(true);
    router.replace(query ? `${pathname}?${query}` : pathname || "/");
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-border bg-amber-50 px-4 py-3 text-sm text-amber-950"
    >
      <div className="mx-auto flex max-w-5xl flex-wrap items-start justify-between gap-3">
        <p>
          You signed in successfully, but the previous page is no longer available for this
          account. You were taken to your authorized workspace instead.
        </p>
        <button
          type="button"
          className="shrink-0 font-semibold underline"
          onClick={dismiss}
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
