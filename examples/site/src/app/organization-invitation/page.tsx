"use client";

import { type OstheliaError, useOstheliaClient } from "@osthelia/auth/react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ErrorMessage } from "../../components/ui";

function Invitation() {
  const client = useOstheliaClient();
  const invitationId = useSearchParams().get("token");
  const [state, setState] = useState<"idle" | "accepted">("idle");
  const [error, setError] = useState<OstheliaError | null>(null);
  const accept = async () => {
    if (!invitationId) return;
    const result = await client.organization.acceptInvitation({ invitationId });
    setError(result.error);
    if (!result.error) setState("accepted");
  };
  return (
    <>
      <h1>Organization invitation</h1>
      {state === "accepted" ? (
        <p>You joined the organization.</p>
      ) : (
        <p>
          <button type="button" onClick={() => void accept()} disabled={!invitationId}>
            Accept the invitation
          </button>{" "}
          <span>Log in with the invited email address first.</span>
        </p>
      )}
      <ErrorMessage error={error} />
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Invitation />
    </Suspense>
  );
}
