"use client";

import { usePasskeyResetNotice } from "@osthelia/auth/react";
import { useState } from "react";
import { ErrorMessage, Field } from "../../components/ui";

// A site passes `applies` for the people whose passkeys were reset, and remembers the dismissal itself.
export default function PasskeyNotice() {
  const [remembered, setRemembered] = useState(false);
  const [password, setPassword] = useState("");
  const notice = usePasskeyResetNotice({ applies: true, onDismiss: () => setRemembered(true) });
  return (
    <>
      <h1>Passkey reset</h1>
      {notice.visible ? (
        <section aria-labelledby="notice-title">
          <h2 id="notice-title">Your passkeys were reset</h2>
          <p>Add a new passkey to keep signing in without a password.</p>
          <Field label="Password to add a passkey" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
          <button type="button" onClick={() => void notice.addPasskey({ password: password || undefined })} disabled={notice.pending}>
            Add a passkey
          </button>{" "}
          <button type="button" onClick={notice.dismiss}>
            Not now
          </button>
        </section>
      ) : (
        <p>{remembered ? "Notice dismissed" : "Passkey added"}</p>
      )}
      <ErrorMessage error={notice.error} />
    </>
  );
}
