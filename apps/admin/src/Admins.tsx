import type { OstheliaAdmin } from "@osthelia/id-contract";
import { IconButton } from "./icons.tsx";
import { SortableTable } from "./SortableTable.tsx";
import { ConfirmButton, Field, date, formValues, text, useAction, useLoad } from "./ui.tsx";

const columns = [
  { label: "Name", value: (admin: OstheliaAdmin) => admin.name },
  { label: "Email", value: (admin: OstheliaAdmin) => admin.email },
  { label: "Added", value: (admin: OstheliaAdmin) => Date.parse(admin.added_at) },
  { label: "Account ID", value: (admin: OstheliaAdmin) => admin.user_id },
];

export function Admins() {
  const admins = useLoad<OstheliaAdmin[]>("/admin/admins");
  const action = useAction();
  return (
    <section>
      <h2>Osthelia admins</h2>
      <form
        class="inline"
        onSubmit={async (event) => {
          const form = event.currentTarget as HTMLFormElement;
          const userId = text(formValues(event), "user_id");
          if (await action.run("/admin/admins/add", { user_id: userId }, "The admin was added.", () => void admins.reload())) form.reset();
        }}
      >
        <Field label="Account ID to make an admin">
          <input name="user_id" required />
        </Field>
        <IconButton icon="userAdd" label="Add admin" class="primary" type="submit" disabled={action.busy} />
      </form>
      {action.notice}
      {admins.error && (
        <p class="error" role="alert">
          {admins.error}
        </p>
      )}
      <SortableTable label="Osthelia admins" columns={columns} rows={admins.data ?? []}>
        {(admin) => (
          <tr key={admin.user_id}>
            <th scope="row">{admin.name}</th>
            <td>{admin.email}</td>
            <td>{date(admin.added_at)}</td>
            <td>
              <code>{admin.user_id}</code>
            </td>
            <td>
              <ConfirmButton
                icon="userRemove"
                label="Remove"
                onConfirm={() => void action.run("/admin/admins/remove", { user_id: admin.user_id }, "The admin was removed.", () => void admins.reload())}
              />
            </td>
          </tr>
        )}
      </SortableTable>
    </section>
  );
}
