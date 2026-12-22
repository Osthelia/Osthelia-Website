import type { AdminUser } from "@osthelia/id-contract";
import { useState } from "preact/hooks";
import { Icon, IconButton } from "./icons.tsx";
import { SortableTable } from "./SortableTable.tsx";
import { ConfirmButton, Field, date, formValues, text, useAction, useLoad } from "./ui.tsx";

const columns = [
  { label: "Name", value: (user: AdminUser) => user.name },
  { label: "Username", value: (user: AdminUser) => user.username ?? "" },
  { label: "Email", value: (user: AdminUser) => user.email },
  { label: "Role", value: (user: AdminUser) => Number(user.osthelia_admin) },
  { label: "2FA", value: (user: AdminUser) => Number(user.two_factor_enabled) },
  { label: "Joined", value: (user: AdminUser) => Date.parse(user.created_at) },
  { label: "Account ID", value: (user: AdminUser) => user.id },
];

function Account({ user, onChanged }: { user: AdminUser; onChanged: () => void }) {
  const action = useAction();
  const [changing, setChanging] = useState(false);
  const run = (path: string, message: string, extra = {}) => action.run(path, { user_id: user.id, ...extra }, message, onChanged);
  const twoFactorLabel = user.two_factor_enabled ? "2FA enabled" : "2FA disabled";
  return (
    <>
      <tr>
        <th scope="row">{user.name}</th>
        <td>{user.username && `@${user.username}`}</td>
        <td>
          {user.email} {!user.email_verified && <span class="muted">(unverified)</span>}
        </td>
        <td>{user.osthelia_admin ? "Admin" : "User"}</td>
        <td>
          <span class={user.two_factor_enabled ? "icon-status ok" : "icon-status muted"} role="img" aria-label={twoFactorLabel} title={twoFactorLabel}>
            <Icon name={user.two_factor_enabled ? "shieldCheck" : "shieldOff"} />
          </span>
        </td>
        <td>{date(user.created_at)}</td>
        <td>
          <code>{user.id}</code>
        </td>
        <td>
          <div class="actions table-actions">
            <IconButton icon="mail" label="Change email" aria-expanded={changing} onClick={() => setChanging(!changing)} />
            <ConfirmButton icon="reset" label="Reset 2FA" onConfirm={() => run("/admin/users/reset-two-factor", "Two-factor authentication was reset.")} />
            <ConfirmButton icon="revoke" label="Revoke sessions" onConfirm={() => run("/admin/users/revoke-sessions", "All sessions were revoked.")} />
            <ConfirmButton icon="trash" label="Delete" onConfirm={() => run("/admin/users/delete", "The account was deleted.")} />
          </div>
        </td>
      </tr>
      {(changing || action.error || action.ok) && (
        <tr>
          <td colSpan={columns.length + 1}>
            {changing && (
              <form
                class="inline"
                onSubmit={async (event) => {
                  const email = text(formValues(event), "email");
                  if (await run("/admin/users/change-email", "The email was changed. A verification email was sent.", { email })) setChanging(false);
                }}
              >
                <Field label="New email">
                  <input name="email" type="email" required autoFocus />
                </Field>
                <IconButton icon="check" label="Save email" class="primary" type="submit" disabled={action.busy} />
              </form>
            )}
            {action.notice}
          </td>
        </tr>
      )}
    </>
  );
}

export function Accounts() {
  const [query, setQuery] = useState("");
  const users = useLoad<AdminUser[]>("/admin/users", { query, limit: 50 });
  return (
    <section>
      <h2>Accounts</h2>
      <form
        class="inline"
        onSubmit={(event) => {
          setQuery(text(formValues(event), "query"));
        }}
      >
        <Field label="Search by email, name, username or ID">
          <input name="query" type="search" />
        </Field>
        <IconButton icon="search" label="Search" class="primary" type="submit" />
      </form>
      {users.error && (
        <p class="error" role="alert">
          {users.error}
        </p>
      )}
      <SortableTable label="Accounts" columns={columns} rows={users.data ?? []}>
        {(user) => <Account key={user.id} user={user} onChanged={() => void users.reload()} />}
      </SortableTable>
      {users.data?.length === 0 && <p class="muted">No accounts found.</p>}
    </section>
  );
}
