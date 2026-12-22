import type { Group, GroupMember } from "@osthelia/id-contract";
import { useState } from "preact/hooks";
import { ConfirmButton, Field, date, formValues, text, useAction, useLoad } from "./ui.tsx";

function Members({ group, onChanged }: { group: Group; onChanged: () => void }) {
  const members = useLoad<GroupMember[]>("/admin/groups/members", { group_id: group.id });
  const action = useAction();
  const changed = () => {
    void members.reload();
    onChanged();
  };
  return (
    <div class="nested">
      <form
        class="inline"
        onSubmit={async (event) => {
          const form = event.currentTarget as HTMLFormElement;
          const userId = text(formValues(event), "user_id");
          if (await action.run("/admin/groups/add-member", { group_id: group.id, user_id: userId }, "The member was added.", changed)) form.reset();
        }}
      >
        <Field label="Account ID to add">
          <input name="user_id" required />
        </Field>
        <button class="primary" type="submit" disabled={action.busy}>
          Add member
        </button>
      </form>
      {action.notice}
      {members.error && (
        <p class="error" role="alert">
          {members.error}
        </p>
      )}
      <ul class="list">
        {members.data?.map((member) => (
          <li class="row" key={member.user_id}>
            <div>
              <code>{member.user_id}</code>
              <div class="muted">added {date(member.added_at)}</div>
            </div>
            <div class="actions">
              <ConfirmButton
                label="Remove"
                onConfirm={() =>
                  void action.run("/admin/groups/remove-member", { group_id: group.id, user_id: member.user_id }, "The member was removed.", changed)
                }
              />
            </div>
          </li>
        ))}
      </ul>
      {members.data?.length === 0 && <p class="muted">No members.</p>}
    </div>
  );
}

export function Groups() {
  const groups = useLoad<Group[]>("/admin/groups");
  const action = useAction();
  const [open, setOpen] = useState<string>();
  const reload = () => void groups.reload();
  return (
    <section>
      <h2>Tool groups</h2>
      <form
        class="inline"
        onSubmit={async (event) => {
          const form = event.currentTarget as HTMLFormElement;
          const data = formValues(event);
          const description = text(data, "description");
          const body = { slug: text(data, "slug"), description: description || null };
          if (await action.run("/admin/groups/create", body, "The group was created.", reload)) form.reset();
        }}
      >
        <Field label="Slug">
          <input name="slug" required pattern="[a-z0-9][a-z0-9:_\-]*" maxLength={64} />
        </Field>
        <Field label="Description">
          <input name="description" maxLength={500} />
        </Field>
        <button class="primary" type="submit" disabled={action.busy}>
          Create group
        </button>
      </form>
      {action.notice}
      {groups.error && (
        <p class="error" role="alert">
          {groups.error}
        </p>
      )}
      <ul class="list">
        {groups.data?.map((group) => (
          <li class="row" key={group.id}>
            <div>
              <strong>{group.slug}</strong> <span class="muted">{group.member_count} members</span>
              {group.description && <div class="muted">{group.description}</div>}
            </div>
            <div class="actions">
              <button type="button" class="secondary" onClick={() => setOpen(open === group.id ? undefined : group.id)}>
                {open === group.id ? "Hide members" : "Members"}
              </button>
              <ConfirmButton
                label="Delete"
                onConfirm={() => void action.run("/admin/groups/delete", { group_id: group.id }, "The group was deleted.", reload)}
              />
            </div>
            {open === group.id && <Members group={group} onChanged={reload} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
