"use client";

import { type SocialProvider } from "@osthelia/auth/client";
import { useSignIn } from "@osthelia/auth/react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { ErrorMessage, Field } from "../../components/ui";

const providers: SocialProvider[] = ["discord", "twitch", "twitter"];

export default function Login() {
  const router = useRouter();
  const signIn = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);

  useEffect(() => {
    if (signIn.user) router.push("/settings");
  }, [signIn.user, router]);

  const submitCredentials = (event: FormEvent) => {
    event.preventDefault();
    void signIn.withEmail({ email, password });
  };
  const submitCode = (event: FormEvent) => {
    event.preventDefault();
    void (backup ? signIn.verifyBackupCode({ code }) : signIn.verifyTotp({ code }));
  };

  return (
    <>
      <h1>Log in</h1>
      {signIn.step === "credentials" ? (
        <>
          <form onSubmit={submitCredentials}>
            <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} required />
            <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={setPassword} required />
            <button type="submit" disabled={signIn.pending}>
              Log in
            </button>
          </form>
          <p>
            <button type="button" onClick={() => void signIn.withPasskey()} disabled={signIn.pending}>
              Log in with a passkey
            </button>
          </p>
          <ul aria-label="Other ways to log in">
            {providers.map((provider) => (
              <li key={provider}>
                <button type="button" onClick={() => void signIn.withSocial({ provider, callbackURL: "/settings" })}>
                  Continue with {provider}
                </button>
              </li>
            ))}
          </ul>
          <p>
            <a href="/reset-password">Forgot your password?</a>
          </p>
        </>
      ) : (
        <form onSubmit={submitCode}>
          <h2>Two-factor authentication</h2>
          <Field label={backup ? "Backup code" : "Code from your authenticator"} autoComplete="one-time-code" value={code} onChange={setCode} required />
          <button type="submit" disabled={signIn.pending}>
            Verify
          </button>{" "}
          <button type="button" onClick={() => setBackup(!backup)}>
            {backup ? "Use an authenticator code" : "Use a backup code"}
          </button>
        </form>
      )}
      <ErrorMessage error={signIn.error} />
    </>
  );
}
