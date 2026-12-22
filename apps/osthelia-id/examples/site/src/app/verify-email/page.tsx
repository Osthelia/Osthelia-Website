"use client";

import { useEmailVerification } from "@osthelia/auth/react";
import { useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useEffect, useState } from "react";
import { ErrorMessage, Field } from "../../components/ui";

function VerifyEmail() {
  const params = useSearchParams();
  const token = params.get("token");
  const verification = useEmailVerification();
  const [email, setEmail] = useState("");

  // The link in the email lands here. Osthelia ID confirms the address, signs the user in and sends them on.
  useEffect(() => {
    if (token) window.location.replace(`/o-id/verify-email?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent("/settings")}`);
  }, [token]);

  if (token) return <p>Confirming your email</p>;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void verification.resend({ email, callbackURL: "/settings" });
  };
  return (
    <>
      <h1>Confirm your email</h1>
      {verification.sent ? (
        <p>We sent the link again to {email}.</p>
      ) : (
        <form onSubmit={submit}>
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} required />
          <button type="submit" disabled={verification.pending}>
            Send the link again
          </button>
        </form>
      )}
      <ErrorMessage error={verification.error} />
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}
