"use client";

import { useOrganizationMembers } from "@osthelia/auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useState } from "react";
import { ErrorMessage, Field, Section } from "../../components/ui";

function Members({ organizationId }: { organizationId: string }) {
  const { organization, members, invitations, invite, cancelInvitation, removeMember, setRole, pending, error } = useOrganizationMembers(organizationId);
  const [email, setEmail] = useState("");
  const [role, setInviteRole] = useState("member");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void invite({ email, role }).then((result) => !result.error && setEmail(""));
  };
  return (
    <>
      <h1>{organization?.name ?? "Organization"}</h1>
      <Section title="Members">
        <ul aria-label="Members">
          {members.map((member) => (
            <li key={member.id}>
              {member.user?.email ?? member.userId} ({member.role}){" "}
              <button type="button" onClick={() => void setRole({ memberId: member.id, role: member.role === "owner" ? "member" : "owner" })}>
                Make {member.role === "owner" ? "member" : "owner"}: {member.user?.email ?? member.userId}
              </button>{" "}
              <button type="button" onClick={() => void removeMember(member.id)}>
                Remove {member.user?.email ?? member.userId}
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Invitations">
        <ul aria-label="Pending invitations">
          {invitations
            .filter((invitation) => invitation.status === "pending")
            .map((invitation) => (
              <li key={invitation.id}>
                {invitation.email} ({invitation.role}){" "}
                <button type="button" onClick={() => void cancelInvitation(invitation.id)}>
                  Cancel invitation for {invitation.email}
                </button>
              </li>
            ))}
        </ul>
        <form onSubmit={submit}>
          <Field label="Invite by email" type="email" value={email} onChange={setEmail} required />
          <p>
            <label htmlFor="invite-role">Role</label>{" "}
            <select id="invite-role" value={role} onChange={(event) => setInviteRole(event.target.value)}>
              <option value="member">member</option>
              <option value="owner">owner</option>
            </select>
          </p>
          <button type="submit" disabled={pending}>
            Send invitation
          </button>
        </form>
      </Section>
      <ErrorMessage error={error} />
    </>
  );
}

function Create() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Only the site's server may create an organization.
    const response = await fetch("/api/organizations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, slug }),
    });
    const body = (await response.json()) as { id?: string; code?: string };
    if (response.ok && body.id) router.push(`/organization?id=${encodeURIComponent(body.id)}`);
    else setError(body.code ?? response.statusText);
  };
  return (
    <>
      <h1>Organization</h1>
      <form onSubmit={(event) => void submit(event)}>
        <Field label="Organization name" value={name} onChange={setName} required />
        <Field label="Organization slug" value={slug} onChange={setSlug} required />
        <button type="submit">Create organization</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function Organization() {
  const id = useSearchParams().get("id");
  return id ? <Members organizationId={id} /> : <Create />;
}

export default function Page() {
  return (
    <Suspense>
      <Organization />
    </Suspense>
  );
}
