"use client";

import type { SocialProvider } from "@osthelia/auth/client";
import { useAccountData, useCredentials, useLinkedAccounts, usePasskeys, useProfile, useSessions, useTwoFactor } from "@osthelia/auth/react";
import { type FormEvent, useEffect, useState } from "react";
import { ErrorMessage, Field, Section } from "./ui";

const submit = (action: () => unknown) => (event: FormEvent) => {
  event.preventDefault();
  void action();
};

export function ProfileSection() {
  const { profile, pictures, update, pending, error } = useProfile();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [pronouns, setPronouns] = useState("");
  const [bio, setBio] = useState("");
  const [filled, setFilled] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!profile) return;
    setName(profile.name);
    setUsername(profile.username ?? "");
    setPronouns(profile.pronouns ?? "");
    setBio(profile.bio ?? "");
    setFilled(true);
  }, [profile]);

  return (
    <Section title="Profile">
      {profile && (
        <p>
          Email: <span data-testid="profile-email">{profile.email}</span>
          {profile.email_verified ? " (confirmed)" : " (not confirmed)"}
        </p>
      )}
      <form
        onSubmit={submit(async () => {
          const result = await update({ name, username: username || undefined, pronouns: pronouns || null, bio: bio || null });
          setSaved(!result.error);
        })}
      >
        <fieldset disabled={!filled}>
          <Field label="Name" value={name} onChange={setName} required />
          <Field label="Username" value={username} onChange={setUsername} />
          <Field label="Pronouns" value={pronouns} onChange={setPronouns} />
          <Field label="Bio" value={bio} onChange={setBio} />
          <button type="submit" disabled={pending}>
            Save profile
          </button>
        </fieldset>
        {saved && <output>Profile saved</output>}
      </form>
      <p>Pictures to choose from: {pictures?.length ?? 0}</p>
      <ErrorMessage error={error} />
    </Section>
  );
}

export function EmailSection() {
  const { changeEmail, pending, error } = useCredentials();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <Section title="Email">
      <form
        onSubmit={submit(async () => {
          const result = await changeEmail({ newEmail: email, password: password || undefined, callbackURL: "/settings" });
          setSent(!result.error);
        })}
      >
        <Field label="New email" type="email" autoComplete="email" value={email} onChange={setEmail} required />
        <Field label="Password to change the email" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
        <button type="submit" disabled={pending}>
          Change email
        </button>
        {sent && <output>Check your inbox for the link</output>}
      </form>
      <ErrorMessage error={error} />
    </Section>
  );
}

export function PasswordSection() {
  const { changePassword, setPassword, pending, error } = useCredentials();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [code, setCode] = useState("");
  const [done, setDone] = useState(false);
  return (
    <Section title="Password">
      <form
        onSubmit={submit(async () => {
          const result = await changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
          setDone(!result.error);
        })}
      >
        <Field label="Current password" type="password" autoComplete="current-password" value={current} onChange={setCurrent} required />
        <Field label="New password" type="password" autoComplete="new-password" value={next} onChange={setNext} required />
        <button type="submit" disabled={pending}>
          Change password
        </button>
        {done && <output>Password changed</output>}
      </form>
      <Field label="Two-factor code to set a password" autoComplete="one-time-code" value={code} onChange={setCode} />
      <p>
        <button type="button" onClick={() => void setPassword({ newPassword: next, code: code || undefined })} disabled={pending || !next}>
          Set a password (accounts without one)
        </button>
      </p>
      <ErrorMessage error={error} />
    </Section>
  );
}

export function TwoFactorSection() {
  const twoFactor = useTwoFactor();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [state, setState] = useState("");
  return (
    <Section title="Two-factor authentication">
      <Field label="Password for two-factor changes" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
      <p>
        <button
          type="button"
          onClick={() => void twoFactor.enable({ password }).then((result) => !result.error && setState("Scan the code, then confirm it below"))}
          disabled={twoFactor.pending}
        >
          Enable two-factor authentication
        </button>{" "}
        <button
          type="button"
          onClick={() => void twoFactor.disable({ password }).then((result) => setState(result.error ? "" : "Two-factor authentication is off"))}
          disabled={twoFactor.pending}
        >
          Disable two-factor authentication
        </button>{" "}
        <button type="button" onClick={() => void twoFactor.regenerateBackupCodes({ password })} disabled={twoFactor.pending}>
          Generate new backup codes
        </button>
      </p>
      {state && <output>{state}</output>}
      {twoFactor.setup && (
        <>
          <p>
            Authenticator URI: <code data-testid="totp-uri">{twoFactor.setup.totpURI}</code>
          </p>
          <ul aria-label="Backup codes">
            {twoFactor.setup.backupCodes.map((backupCode) => (
              <li key={backupCode}>{backupCode}</li>
            ))}
          </ul>
          <form onSubmit={submit(() => twoFactor.confirm({ code }).then((result) => !result.error && setState("Two-factor authentication is on")))}>
            <Field label="Code from your authenticator" autoComplete="one-time-code" value={code} onChange={setCode} required />
            <button type="submit" disabled={twoFactor.pending}>
              Confirm code
            </button>
          </form>
        </>
      )}
      {twoFactor.backupCodes && (
        <ul aria-label="New backup codes">
          {twoFactor.backupCodes.map((backupCode) => (
            <li key={backupCode}>{backupCode}</li>
          ))}
        </ul>
      )}
      <ErrorMessage error={twoFactor.error} />
    </Section>
  );
}

function PasskeyRow({ id, name, rename, remove }: { id: string; name: string; rename: (name: string) => unknown; remove: () => unknown }) {
  const [value, setValue] = useState(name);
  return (
    <li>
      <label htmlFor={`passkey-${id}`}>Passkey name</label> <input id={`passkey-${id}`} value={value} onChange={(event) => setValue(event.target.value)} />{" "}
      <button type="button" onClick={() => void rename(value)}>
        Rename
      </button>{" "}
      <button type="button" onClick={() => void remove()}>
        Remove
      </button>
    </li>
  );
}

export function PasskeysSection() {
  const { passkeys, add, rename, remove, pending, error } = usePasskeys();
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  return (
    <Section title="Passkeys">
      <ul aria-label="Your passkeys">
        {passkeys?.map((passkey) => (
          <PasskeyRow
            key={passkey.id}
            id={passkey.id}
            name={passkey.name ?? ""}
            rename={(next) => rename({ id: passkey.id, name: next })}
            remove={() => remove({ id: passkey.id })}
          />
        ))}
      </ul>
      <form onSubmit={submit(() => add({ name: name || undefined, password: password || undefined }))}>
        <Field label="New passkey name" value={name} onChange={setName} />
        <Field label="Password to add a passkey" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
        <button type="submit" disabled={pending}>
          Add a passkey
        </button>
      </form>
      <ErrorMessage error={error} />
    </Section>
  );
}

const providers: SocialProvider[] = ["discord", "twitch", "twitter"];

export function LinkedAccountsSection() {
  const { accounts, link, unlink, pending, error } = useLinkedAccounts();
  const [password, setPassword] = useState("");
  return (
    <Section title="Linked accounts">
      <ul aria-label="Linked accounts">
        {accounts?.map((account) => (
          <li key={account.id}>
            {account.providerId}{" "}
            {account.providerId !== "credential" && (
              <button type="button" onClick={() => void unlink({ providerId: account.providerId, accountId: account.accountId })}>
                Unlink {account.providerId}
              </button>
            )}
          </li>
        ))}
      </ul>
      <Field label="Password to link an account" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
      <ul aria-label="Accounts to link">
        {providers.map((provider) => (
          <li key={provider}>
            <button type="button" onClick={() => void link({ provider, password: password || undefined, callbackURL: "/settings" })} disabled={pending}>
              Link {provider}
            </button>
          </li>
        ))}
      </ul>
      <ErrorMessage error={error} />
    </Section>
  );
}

export function SessionsSection() {
  const { sessions, revoke, revokeAll, pending, error } = useSessions();
  return (
    <Section title="Sessions">
      <ul aria-label="Your sessions">
        {sessions?.map((session) => (
          <li key={session.id}>
            {session.current ? "This session" : "Another session"} ({session.auth_method ?? "unknown method"}){" "}
            {!session.current && (
              <button type="button" onClick={() => void revoke(session.id)}>
                Sign out this session
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => void revokeAll()} disabled={pending}>
        Sign out everywhere
      </button>
      <ErrorMessage error={error} />
    </Section>
  );
}

export function DataSection() {
  const { exportData, deleteAccount, data, pending, error } = useAccountData();
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  return (
    <Section title="Your data">
      <Field label="Password to confirm" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
      <p>
        <button type="button" onClick={() => void exportData({ password })} disabled={pending}>
          Export my data
        </button>
      </p>
      {data && <output>Export ready for {data.profile.email}</output>}
      <p>
        <label>
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> I understand deleting my account cannot be
          undone
        </label>
      </p>
      <button
        type="button"
        onClick={() =>
          void deleteAccount({ password }).then((result) => {
            if (!result.error) window.location.assign("/");
          })
        }
        disabled={pending || !confirmed}
      >
        Delete my account
      </button>
      <ErrorMessage error={error} />
    </Section>
  );
}
