"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function RecoverConfirmForm({
  tokenHash,
  otpType,
  nextParam,
  redirectToParam,
}: {
  tokenHash: string;
  otpType: "invite" | "recovery";
  nextParam: string | null;
  redirectToParam: string | null;
}) {
  const [submitting, setSubmitting] = useState(false);

  return (
    <form
      action="/auth/recover/confirm"
      method="post"
      className="space-y-4"
      onSubmit={(event) => {
        if (submitting) {
          event.preventDefault();
          return;
        }
        setSubmitting(true);
      }}
    >
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={otpType} />
      {nextParam ? <input type="hidden" name="next" value={nextParam} /> : null}
      {redirectToParam ? (
        <input type="hidden" name="redirect_to" value={redirectToParam} />
      ) : null}
      <Button
        type="submit"
        className="w-full"
        disabled={submitting}
        loading={submitting}
        loadingLabel="Verifying link..."
      >
        Continue to reset password
      </Button>
    </form>
  );
}
