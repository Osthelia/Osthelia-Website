import type { AccountActivityEntry, AccountActivityPage } from "@osthelia/id-contract";
import { useState } from "preact/hooks";
import { call, isError } from "./api.ts";
import { Field, Notice, date, formValues, text } from "./ui.tsx";

export function Activity() {
  const [entries, setEntries] = useState<AccountActivityEntry[]>();
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [userId, setUserId] = useState("");
  const load = async (user: string, before?: string) => {
    const result = await call<AccountActivityPage>("/admin/activity", { method: "GET", query: { user_id: user, before, limit: 50 } });
    if (isError(result)) return setError(result.error);
    setError(undefined);
    setEntries((current) => (before ? [...(current ?? []), ...result.data.entries] : result.data.entries));
    setNext(result.data.next_cursor);
  };
  return (
    <section>
      <h2>Account activity</h2>
      <form
        class="inline"
        onSubmit={(event) => {
          const user = text(formValues(event), "user_id");
          setUserId(user);
          void load(user);
        }}
      >
        <Field label="Account ID (empty for everyone)">
          <input name="user_id" />
        </Field>
        <button class="primary" type="submit">
          Show activity
        </button>
      </form>
      <Notice error={error} />
      {entries && (
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Type</th>
              <th>Account</th>
              <th>Done by</th>
              <th>Site</th>
              <th>IP</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td>{date(entry.created_at)}</td>
                <td>{entry.type}</td>
                <td>{entry.user_id}</td>
                <td>{entry.actor_user_id}</td>
                <td>{entry.site_id}</td>
                <td>{entry.ip_address}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {entries?.length === 0 && <p class="muted">No activity.</p>}
      {next && (
        <button type="button" class="secondary" onClick={() => void load(userId, next)}>
          Load more
        </button>
      )}
    </section>
  );
}
