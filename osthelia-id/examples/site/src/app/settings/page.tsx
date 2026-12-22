"use client";

import { useSession } from "@osthelia/auth/react";
import {
  DataSection,
  EmailSection,
  LinkedAccountsSection,
  PasskeysSection,
  PasswordSection,
  ProfileSection,
  SessionsSection,
  TwoFactorSection,
} from "../../components/settings";

export default function Settings() {
  const { session, pending } = useSession();
  if (pending) return <p>Loading</p>;
  if (!session) {
    return (
      <>
        <h1>Settings</h1>
        <p>
          <a href="/login">Log in</a> to change your settings.
        </p>
      </>
    );
  }
  return (
    <>
      <h1>Settings</h1>
      <p data-testid="signed-in">Signed in as {session.user.email}</p>
      <ProfileSection />
      <EmailSection />
      <PasswordSection />
      <TwoFactorSection />
      <PasskeysSection />
      <LinkedAccountsSection />
      <SessionsSection />
      <DataSection />
    </>
  );
}
