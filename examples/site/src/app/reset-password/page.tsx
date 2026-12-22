"use client";

import { usePasswordReset } from "@osthelia/auth/react";
import { type FormEvent, Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ErrorMessage, Field } from "../../components/ui";

function ResetPassword() {
  const token = useSearchParams().get("token");
  const reset = usePasswordReset();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  if (reset.done) {
    return (
      <>
        <h1>Password changed</h1>
        <p>
          <a href="/login">Log in</a> with your new password.
        </p>
      </>
    );
  }
  if (token) {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      void reset.reset({ newPassword: password, token });
    };
    return (
      <>
        <h1>Choose a new password</h1>
        <form onSubmit={submit}>
          <Field label="New password" type="password" autoComplete="new-password" value={password} onChange={setPassword} required />
          <button type="submit" disabled={reset.pending}>
            Change password
          </button>
        </form>
        <ErrorMessage error={reset.error} />
      </>
    );
  }
  if (reset.requested) {
    return (
      <>
        <h1>Check your email</h1>
        <p>If {email} has an account, we sent a link to reset the password.</p>
      </>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void reset.request({ email, redirectTo: "/reset-password" });
  };
  return (
    <>
      <h1>Reset your password</h1>
      <form onSubmit={submit}>
        <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} required />
        <button type="submit" disabled={reset.pending}>
          Send the link
        </button>
      </form>
      <ErrorMessage error={reset.error} />
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <ResetPassword />
    </Suspense>
  );
}
