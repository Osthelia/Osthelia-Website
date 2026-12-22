"use client";

import { useSignUp } from "@osthelia/auth/react";
import { type FormEvent, useState } from "react";
import { ErrorMessage, Field } from "../../components/ui";

export default function Register() {
  const { signUp, isUsernameAvailable, pending, error } = useSignUp();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await signUp({ name, email, password, username });
    if (!result.error) setDone(true);
  };
  const check = async () => {
    if (!username) return setAvailable(null);
    const result = await isUsernameAvailable(username);
    setAvailable(result.error ? null : result.data.available);
  };

  if (done) {
    return (
      <>
        <h1>Check your email</h1>
        <p>We sent a link to confirm {email}.</p>
      </>
    );
  }
  return (
    <>
      <h1>Register</h1>
      <form onSubmit={(event) => void submit(event)}>
        <Field label="Name" autoComplete="name" value={name} onChange={setName} required />
        <Field label="Username" autoComplete="username" value={username} onChange={setUsername} required />
        <p>
          <button type="button" onClick={() => void check()}>
            Check username
          </button>{" "}
          {available !== null && <output>{available ? "Username is available" : "Username is taken"}</output>}
        </p>
        <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} required />
        <Field label="Password" type="password" autoComplete="new-password" value={password} onChange={setPassword} required />
        <button type="submit" disabled={pending}>
          Register
        </button>
      </form>
      <ErrorMessage error={error} />
    </>
  );
}
