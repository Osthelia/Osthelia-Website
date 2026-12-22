"use client";

import { useLogout, useSession } from "@osthelia/auth/react";
import { ErrorMessage } from "../../components/ui";

export default function Logout() {
  const { session, pending: loading } = useSession();
  const logout = useLogout();
  if (logout.done) {
    return (
      <>
        <h1>You are logged out</h1>
        <p>This only ended your session on this site.</p>
      </>
    );
  }
  return (
    <>
      <h1>Log out</h1>
      {loading ? (
        <p>Loading</p>
      ) : session ? (
        <>
          <p>Log out of this site?</p>
          <button type="button" onClick={() => void logout.signOut()} disabled={logout.pending}>
            Log out
          </button>
        </>
      ) : (
        <p>You are not logged in.</p>
      )}
      <ErrorMessage error={logout.error} />
    </>
  );
}
