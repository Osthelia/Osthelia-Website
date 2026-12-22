"use client";

import { useSession } from "@osthelia/auth/react";

export default function Home() {
  const { session, pending } = useSession();
  return (
    <>
      <h1>Osthelia example site</h1>
      {pending ? <p>Loading</p> : session ? <p data-testid="signed-in">Signed in as {session.user.email}</p> : <p data-testid="signed-out">Not signed in</p>}
    </>
  );
}
