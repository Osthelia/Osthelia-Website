"use client";

import type { AccountOrganization } from "@osthelia/id-contract";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import {
  cancelInvitation,
  deleteRole,
  inviteMember,
  leaveOrganization,
  removeMember,
  saveOrganization,
  saveRole,
  setMemberRoles,
  setOwner,
} from "@/actions/organizations";
import { Button } from "@/components/ui/button";
import { toOrganizationInput, validateEmail, validateName, validateOrganization, ROLE_NAME_MAX, type OrganizationErrors } from "@/lib/organizations";
import { platformLabel, PROFILE_PLATFORMS } from "@/lib/team";
import { cn } from "@/lib/utils";
import { Avatar } from "./avatar";
import { TextField } from "./form-parts";
import { Modal } from "./modal";
import { useOrganizationAction } from "./use-organization-action";

export function Organizations({ organizations, userId }: { organizations: AccountOrganization[]; userId: string }) {
  const t = useTranslations("organizations");
  if (!organizations.length) return <p className="lead profile-panel">{t("empty")}</p>;
  return (
    <div className="profile-panel flex flex-col gap-6">
      {organizations.map((organization) => (
        <OrganizationCard key={organization.id} organization={organization} userId={userId} />
      ))}
    </div>
  );
}

type Confirmation = { title: string; body: string; run: () => void };

function OrganizationCard({ organization, userId }: { organization: AccountOrganization; userId: string }) {
  const t = useTranslations("organizations");
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const action = useOrganizationAction();
  const owner = organization.role === "owner";
  const leave = () => setConfirmation({ title: t("leave"), body: organization.name, run: () => action.run(() => leaveOrganization(organization.id)) });

  return (
    <article className="card">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={organization.name} src={organization.logo_light ?? organization.logo} />
        <div>
          <h2 className="h3">{organization.name}</h2>
          <p className="muted">{t(owner ? "owner" : "member")}</p>
        </div>
        <Button className="ml-auto" variant="secondary" small aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? "close" : owner ? "manage" : "view")}
        </Button>
      </div>
      {open ? (
        <div className="mt-8 flex flex-col gap-10">
          {action.alert}
          {owner ? <DetailsForm organization={organization} /> : null}
          <Members organization={organization} userId={userId} action={action} confirm={setConfirmation} />
          {owner ? <Roles organization={organization} action={action} confirm={setConfirmation} /> : null}
          <div>
            <Button variant="secondary" small disabled={action.pending} onClick={leave}>
              {t("leave")}
            </Button>
          </div>
        </div>
      ) : null}
      <Modal open={!!confirmation} title={confirmation?.title ?? ""} onClose={() => setConfirmation(null)}>
        <p className="muted">{confirmation?.body}</p>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" small onClick={() => setConfirmation(null)}>
            {t("cancel")}
          </Button>
          <Button
            small
            onClick={() => {
              confirmation?.run();
              setConfirmation(null);
            }}
          >
            {t("confirm")}
          </Button>
        </div>
      </Modal>
    </article>
  );
}

function Submit({ pending, label }: { pending: boolean; label: string }) {
  return (
    <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>
      {label}
      {pending ? <Loader2 className="animate-spin" aria-hidden="true" strokeWidth={1.6} /> : null}
    </button>
  );
}

function DetailsForm({ organization }: { organization: AccountOrganization }) {
  const t = useTranslations("organizations");
  const initial = toOrganizationInput(organization);
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<OrganizationErrors>({});
  const action = useOrganizationAction();
  const message = (field: keyof OrganizationErrors) => (errors[field] ? t(`errors.${errors[field]}`) : undefined);
  const field = (name: "name" | "logo" | "logoLight", required: boolean) => (
    <TextField
      id={`${organization.id}-${name}`}
      name={name}
      label={t(name)}
      placeholder={name === "name" ? "" : "https://"}
      autoComplete="off"
      required={required}
      valid={false}
      value={values[name]}
      error={message(name)}
      onChange={(event) => setValues({ ...values, [name]: event.target.value })}
    />
  );

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validateOrganization(values, initial).errors;
    setErrors(found);
    if (!Object.keys(found).length) action.run(() => saveOrganization(organization.id, values), setErrors);
  }

  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      <p className="help">{t("shared")}</p>
      {action.alert}
      {field("name", true)}
      <div className="form-row">
        {field("logo", false)}
        {field("logoLight", false)}
        {PROFILE_PLATFORMS.map((platform) => (
          <TextField
            key={platform}
            id={`${organization.id}-${platform}`}
            name={platform}
            label={platformLabel(platform)}
            placeholder={t("handlePlaceholder")}
            autoComplete="off"
            required={false}
            valid={false}
            value={values.socials[platform]}
            error={message(platform)}
            onChange={(event) => setValues({ ...values, socials: { ...values.socials, [platform]: event.target.value } })}
          />
        ))}
      </div>
      <div className="form-foot">
        <p className="help" role="status">
          {action.done ? t("saved") : null}
        </p>
        <Submit pending={action.pending} label={t("save")} />
      </div>
    </form>
  );
}

type SectionProps = {
  organization: AccountOrganization;
  action: ReturnType<typeof useOrganizationAction>;
  confirm: (confirmation: Confirmation) => void;
};

function Members({ organization, userId, action, confirm }: SectionProps & { userId: string }) {
  const t = useTranslations("organizations");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string>();
  const invite = useOrganizationAction();
  const owner = organization.role === "owner";

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validateEmail(email.trim());
    setError(found && t(`errors.${found}`));
    if (found) return;
    invite.run(
      () => inviteMember(organization.id, email),
      (errors) => setError(errors.email && t(`errors.${errors.email}`)),
      () => setEmail(""),
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <h3 className="h3">{t("members")}</h3>
      {owner ? (
        <form className="form" onSubmit={onSubmit} noValidate>
          {invite.alert}
          <TextField
            id={`${organization.id}-email`}
            name="email"
            label={t("email")}
            placeholder={t("emailPlaceholder")}
            autoComplete="off"
            inputMode="email"
            valid={false}
            value={email}
            error={error}
            onChange={(event) => setEmail(event.target.value)}
          />
          <div className="form-foot">
            <p className="help" role="status">
              {invite.done ? t("invited") : null}
            </p>
            <Submit pending={invite.pending} label={t("invite")} />
          </div>
        </form>
      ) : null}
      {organization.invitations.map((invitation) => (
        <div key={invitation.id} className="flex flex-wrap items-center gap-3">
          <span className="muted">
            {invitation.email} ({t("pending")})
          </span>
          <Button className="ml-auto" variant="secondary" small disabled={action.pending} onClick={() => action.run(() => cancelInvitation(invitation.id))}>
            {t("cancelInvitation")}
          </Button>
        </div>
      ))}
      {organization.members.map((member) => (
        <div key={member.user_id} className="flex flex-col gap-3 border-t border-[var(--color-line)] pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <Avatar name={member.name} src={member.picture} />
            <div>
              <p>{member.name}</p>
              <p className="muted">{t(member.role)}</p>
            </div>
            {owner && member.user_id !== userId ? (
              <div className="ml-auto flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  small
                  disabled={action.pending}
                  onClick={() => {
                    const run = () => action.run(() => setOwner(organization.id, member.member_id, member.role !== "owner"));
                    confirm({ title: t(member.role === "owner" ? "makeMember" : "makeOwner"), body: member.name, run });
                  }}
                >
                  {t(member.role === "owner" ? "makeMember" : "makeOwner")}
                </Button>
                <Button
                  variant="secondary"
                  small
                  disabled={action.pending}
                  onClick={() =>
                    confirm({ title: t("remove"), body: member.name, run: () => action.run(() => removeMember(organization.id, member.member_id)) })
                  }
                >
                  {t("remove")}
                </Button>
              </div>
            ) : null}
          </div>
          {member.role === "member" && organization.roles.length ? (
            <div className="flex flex-wrap gap-2">
              {organization.roles
                .filter((role) => owner || member.role_ids.includes(role.id))
                .map((role) => {
                  const held = member.role_ids.includes(role.id);
                  const next = held ? member.role_ids.filter((id) => id !== role.id) : [...member.role_ids, role.id];
                  return (
                    <button
                      key={role.id}
                      type="button"
                      className={cn("chip transition active:scale-95", held && "!border-[var(--color-violet)] !bg-[#f4edff]")}
                      aria-pressed={held}
                      disabled={!owner || action.pending}
                      onClick={() => action.run(() => setMemberRoles(organization.id, member.user_id, next))}
                    >
                      {role.name}
                    </button>
                  );
                })}
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}

function RoleForm({ organizationId, role }: { organizationId: string; role?: { id: string; name: string } }) {
  const t = useTranslations("organizations");
  const [name, setName] = useState(role?.name ?? "");
  const [error, setError] = useState<string>();
  const action = useOrganizationAction();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validateName(name.trim(), ROLE_NAME_MAX);
    setError(found && t(`errors.${found}`));
    if (found) return;
    action.run(
      () => saveRole(organizationId, role?.id ?? null, name),
      (errors) => setError(errors.role && t(`errors.${errors.role}`)),
      () => (role ? undefined : setName("")),
    );
  }

  return (
    <form className="flex flex-1 flex-col gap-2" onSubmit={onSubmit} noValidate>
      {action.alert}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <TextField
            id={`${organizationId}-role-${role?.id ?? "new"}`}
            name="role"
            label={t("roleName")}
            placeholder={t("roleName")}
            autoComplete="off"
            valid={false}
            value={name}
            error={error}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Submit pending={action.pending} label={t(role ? "rename" : "addRole")} />
      </div>
    </form>
  );
}

function Roles({ organization, action, confirm }: SectionProps) {
  const t = useTranslations("organizations");
  return (
    <section className="flex flex-col gap-4">
      <h3 className="h3">{t("roles")}</h3>
      <p className="help">{t("rolesHint")}</p>
      <RoleForm organizationId={organization.id} />
      {organization.roles.length ? null : <p className="muted">{t("noRoles")}</p>}
      {organization.roles.map((role) => (
        <div key={role.id} className="flex flex-wrap items-end gap-3">
          <RoleForm organizationId={organization.id} role={role} />
          <Button
            variant="secondary"
            small
            disabled={action.pending}
            onClick={() => confirm({ title: t("deleteRole"), body: role.name, run: () => action.run(() => deleteRole(organization.id, role.id)) })}
          >
            {t("deleteRole")}
          </Button>
        </div>
      ))}
    </section>
  );
}
