import type { AdminOAuthClient } from "@osthelia/id-contract";
import { useState } from "preact/hooks";
import { lines } from "./api.ts";
import { ConfirmButton, Field, Secret, date, formValues, text, useAction, useLoad } from "./ui.tsx";

const checked = (data: FormData, name: string) => data.get(name) === "on";

/** The fields of a client as the OAuth client endpoints take them. */
export function readClient(data: FormData, creating: boolean) {
  // The OAuth endpoints reject an empty list or an empty scope, so those are left out.
  const postLogout = lines(String(data.get("post_logout_redirect_uris") ?? ""));
  const scope = text(data, "scope");
  const body: Record<string, unknown> = {
    client_name: text(data, "client_name"),
    redirect_uris: lines(String(data.get("redirect_uris") ?? "")),
    ...(postLogout.length ? { post_logout_redirect_uris: postLogout } : {}),
    ...(scope ? { scope } : {}),
    skip_consent: checked(data, "skip_consent"),
    enable_end_session: checked(data, "enable_end_session"),
  };
  if (creating) body.token_endpoint_auth_method = text(data, "token_endpoint_auth_method");
  else body.disabled = checked(data, "disabled");
  return body;
}

function ClientForm({
  client,
  onSaved,
  onCancel,
  onSecret,
}: {
  client?: AdminOAuthClient;
  onSaved: () => void;
  onCancel: () => void;
  onSecret: (secret: string) => void;
}) {
  const action = useAction();
  return (
    <form
      class="stack"
      onSubmit={async (event) => {
        const body = readClient(formValues(event), !client);
        const saved = client
          ? await action.run("/admin/oauth-clients/update", { client_id: client.client_id, update: body }, "The client was saved.")
          : await action.run<{ client_secret?: string }>("/admin/oauth-clients/create", body, "The client was created.", (data) => {
              if (data.client_secret) onSecret(data.client_secret);
            });
        if (saved) onSaved();
      }}
    >
      <Field label="Name">
        <input name="client_name" required defaultValue={client?.client_name ?? ""} />
      </Field>
      <Field label="Redirect URIs (one per line)">
        <textarea name="redirect_uris" rows={2} required defaultValue={client?.redirect_uris.join("\n")} />
      </Field>
      <Field label="Post-logout redirect URIs (one per line)">
        <textarea name="post_logout_redirect_uris" rows={2} defaultValue={client?.post_logout_redirect_uris.join("\n")} />
      </Field>
      <Field label="Scopes (space separated)">
        <input name="scope" defaultValue={client?.scope ?? ""} />
      </Field>
      {!client && (
        <Field label="Token endpoint authentication">
          <select name="token_endpoint_auth_method">
            <option value="client_secret_basic">Client secret (basic)</option>
            <option value="client_secret_post">Client secret (post)</option>
            <option value="none">None (public client)</option>
          </select>
        </Field>
      )}
      <label class="check">
        <input name="skip_consent" type="checkbox" defaultChecked={client?.skip_consent} /> Skip the consent screen
      </label>
      <label class="check">
        <input name="enable_end_session" type="checkbox" defaultChecked={client?.enable_end_session} /> Allow logging out through the client
      </label>
      {client && (
        <label class="check">
          <input name="disabled" type="checkbox" defaultChecked={client.disabled} /> Disabled
        </label>
      )}
      {action.notice}
      <div class="actions">
        <button class="primary" type="submit" disabled={action.busy}>
          {client ? "Save client" : "Create client"}
        </button>
        <button class="secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ClientRow({ client, onChanged }: { client: AdminOAuthClient; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [secret, setSecret] = useState<string>();
  const action = useAction();
  return (
    <li class="row">
      <div>
        <strong>{client.client_name ?? "Unnamed client"}</strong>
        {client.internal && <span class="tag">internal</span>}
        {client.disabled && <span class="tag">disabled</span>}
        <div class="muted">created {date(client.created_at)}</div>
        <code class="muted">{client.client_id}</code>
      </div>
      <div class="actions">
        <button type="button" class="secondary" onClick={() => setEditing(!editing)}>
          {editing ? "Close" : "Edit"}
        </button>
        <button
          type="button"
          class="danger"
          onClick={() =>
            void action.run<{ client_secret?: string }>(
              "/admin/oauth-clients/rotate-secret",
              { client_id: client.client_id },
              "The secret was rotated.",
              (data) => setSecret(data.client_secret),
            )
          }
        >
          Rotate secret
        </button>
        <ConfirmButton
          label="Delete"
          onConfirm={() => void action.run("/admin/oauth-clients/delete", { client_id: client.client_id }, "The client was deleted.", onChanged)}
        />
      </div>
      {action.notice}
      {secret && <Secret label="New client secret" value={secret} />}
      {editing && (
        <ClientForm
          client={client}
          onSecret={setSecret}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChanged();
          }}
        />
      )}
    </li>
  );
}

export function Clients() {
  const clients = useLoad<AdminOAuthClient[]>("/admin/oauth-clients");
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<string>();
  return (
    <section>
      <h2>OAuth clients</h2>
      <button type="button" class="primary" onClick={() => setCreating(!creating)}>
        {creating ? "Close" : "New client"}
      </button>
      {secret && <Secret label="Client secret" value={secret} />}
      {creating && (
        <ClientForm
          onSecret={setSecret}
          onCancel={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            void clients.reload();
          }}
        />
      )}
      {clients.error && (
        <p class="error" role="alert">
          {clients.error}
        </p>
      )}
      <ul class="list">
        {clients.data?.map((client) => (
          <ClientRow key={client.client_id} client={client} onChanged={() => void clients.reload()} />
        ))}
      </ul>
    </section>
  );
}
