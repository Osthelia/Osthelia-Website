import { type AdminSite, centralSiteSlug } from "@osthelia/id-contract";
import { useState } from "preact/hooks";
import { lines } from "./api.ts";
import { Field, Notice, Secret, formValues, text, useAction, useLoad } from "./ui.tsx";

type MapName = "page_urls" | "legal_links" | "email_branding";

interface Option {
  key: string;
  label: string;
  hint: string;
  kind: "url" | "color";
  placeholder?: string;
}

/** Page URLs are optional until an email needs them. */
export const siteOptions: Record<MapName, { title: string; description: string; options: Option[] }> = {
  page_urls: {
    title: "Page URLs",
    description: "Pages of the site that emails link to. `{locale}` is replaced with the language of the email.",
    options: [
      { key: "verifyEmail", label: "Verify email page", hint: "Needed to send verification emails. The token is added to the link.", kind: "url" },
      { key: "resetPassword", label: "Reset password page", hint: "Needed to send password reset emails. The token is added to the link.", kind: "url" },
      { key: "organizationInvitation", label: "Organization invitation page", hint: "Needed to send organization invitations.", kind: "url" },
      { key: "login", label: "Login page", hint: "Needed for the email to someone who registers with an address that already has an account.", kind: "url" },
    ],
  },
  legal_links: {
    title: "Legal links",
    description: "Links to the site's legal texts.",
    options: [
      { key: "terms", label: "Terms of service", hint: "", kind: "url" },
      { key: "privacy", label: "Privacy policy", hint: "", kind: "url" },
    ],
  },
  email_branding: {
    title: "Email branding",
    description: "How emails from this site look. Anything left empty uses the default.",
    options: [
      { key: "logoUrl", label: "Logo URL", hint: "Shown instead of the site name.", kind: "url" },
      { key: "accentColor", label: "Accent colour", hint: "Hex colour for the name and the button.", kind: "color", placeholder: "#9b5cff" },
      { key: "backgroundColor", label: "Background colour", hint: "Hex colour.", kind: "color", placeholder: "#f4f4f5" },
      { key: "textColor", label: "Text colour", hint: "Hex colour.", kind: "color", placeholder: "#18181b" },
    ],
  },
};

const maps = Object.keys(siteOptions) as MapName[];
const fieldName = (map: MapName, key: string) => `${map}.${key}`;

function validUrl(value: string) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol) && value.length <= 2048;
  } catch {
    return false;
  }
}

/** Omit blank fields and preserve unknown options. */
function readMap(data: FormData, map: MapName, existing: Record<string, string>): Record<string, string> | string {
  const { title, options } = siteOptions[map];
  const known = new Set(options.map((option) => option.key));
  const result = Object.fromEntries(Object.entries(existing).filter(([key]) => !known.has(key)));
  for (const option of options) {
    const value = text(data, fieldName(map, option.key));
    if (value === "") continue;
    if (option.kind === "url" && !validUrl(value)) return `${title}: ${option.label} must be an http or https URL`;
    if (option.kind === "color" && !/^#(?:[0-9a-f]{3}){1,2}$/i.test(value)) return `${title}: ${option.label} must be a hex colour such as #9b5cff`;
    result[option.key] = value;
  }
  return result;
}

/** Return the API payload or the first validation error. */
export function readSite(data: FormData, existing?: AdminSite): Record<string, unknown> | string {
  const values = {} as Record<MapName, Record<string, string>>;
  for (const map of maps) {
    const read = readMap(data, map, existing?.[map] ?? {});
    if (typeof read === "string") return read;
    values[map] = read;
  }
  const webhook = text(data, "webhook_url");
  return {
    host: text(data, "host"),
    slug: existing?.slug === centralSiteSlug ? undefined : text(data, "slug"),
    name: text(data, "name"),
    home_url: text(data, "home_url"),
    email_from: text(data, "email_from"),
    default_locale: text(data, "default_locale"),
    locales: lines(String(data.get("locales") ?? "")),
    allowed_redirect_origins: lines(String(data.get("allowed_redirect_origins") ?? "")),
    service_scopes: lines(String(data.get("service_scopes") ?? "")),
    webhook_url: webhook === "" ? null : webhook,
    ...values,
  };
}

function OptionSection({ map, site }: { map: MapName; site?: AdminSite }) {
  const { title, description, options } = siteOptions[map];
  return (
    <fieldset>
      <legend>{title}</legend>
      <p class="muted">{description}</p>
      {options.map((option) => (
        <Field key={option.key} label={option.label}>
          <input
            name={fieldName(map, option.key)}
            inputMode={option.kind === "url" ? "url" : "text"}
            placeholder={option.placeholder}
            defaultValue={site?.[map][option.key] ?? ""}
          />
          {option.hint && <small class="muted">{option.hint}</small>}
        </Field>
      ))}
    </fieldset>
  );
}

function SiteForm({ site, onSaved, onCancel }: { site?: AdminSite; onSaved: () => void; onCancel: () => void }) {
  const action = useAction();
  const [problem, setProblem] = useState<string>();
  return (
    <form
      class="stack"
      onSubmit={async (event) => {
        const body = readSite(formValues(event), site);
        if (typeof body === "string") return setProblem(body);
        setProblem(undefined);
        const saved = site
          ? await action.run("/admin/sites/update", { id: site.id, update: body }, "The site was saved.")
          : await action.run("/admin/sites/create", body, "The site was created.");
        if (saved) onSaved();
      }}
    >
      <Field label="Name">
        <input name="name" required defaultValue={site?.name} />
      </Field>
      <Field label="Slug">
        <input name="slug" required pattern="[a-z0-9\-]{1,64}" defaultValue={site?.slug} disabled={site?.slug === centralSiteSlug} />
        {site?.slug === centralSiteSlug && <small class="muted">The slug of the central site can't be changed.</small>}
      </Field>
      <Field label="Host">
        <input name="host" required defaultValue={site?.host} />
      </Field>
      <Field label="Home URL">
        <input name="home_url" type="url" required defaultValue={site?.home_url} />
      </Field>
      <Field label="Email sender">
        <input name="email_from" type="email" required defaultValue={site?.email_from} />
      </Field>
      <Field label="Default locale">
        <input name="default_locale" required defaultValue={site?.default_locale ?? "en"} />
      </Field>
      <Field label="Locales (one per line)">
        <textarea name="locales" rows={2} defaultValue={site?.locales.join("\n")} />
      </Field>
      <OptionSection map="page_urls" site={site} />
      <OptionSection map="legal_links" site={site} />
      <OptionSection map="email_branding" site={site} />
      <Field label="Allowed redirect origins (one per line)">
        <textarea name="allowed_redirect_origins" rows={2} defaultValue={site?.allowed_redirect_origins.join("\n")} />
      </Field>
      <Field label="Webhook URL (empty for none)">
        <input name="webhook_url" type="url" defaultValue={site?.webhook_url ?? ""} />
      </Field>
      <Field label="Service scopes (one per line)">
        <textarea name="service_scopes" rows={2} defaultValue={site?.service_scopes.join("\n")} />
      </Field>
      {problem ? <Notice error={problem} /> : action.notice}
      <div class="actions">
        <button class="primary" type="submit" disabled={action.busy}>
          {site ? "Save site" : "Create site"}
        </button>
        <button class="secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function SiteRow({ site, onChanged }: { site: AdminSite; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [secret, setSecret] = useState<{ label: string; value: string }>();
  const action = useAction();
  return (
    <li class="row">
      <div>
        <strong>{site.name}</strong>{" "}
        <span class="muted">
          {site.slug} · {site.host}
        </span>
        <div class="muted">
          Service key {site.has_service_key ? "set" : "not set"} · webhook secret {site.has_webhook_secret ? "set" : "not set"}
        </div>
      </div>
      <div class="actions">
        <button type="button" class="secondary" onClick={() => setEditing(!editing)}>
          {editing ? "Close" : "Edit"}
        </button>
        <button
          type="button"
          class="danger"
          onClick={() =>
            void action.run<{ service_key: string }>("/admin/sites/rotate-service-key", { id: site.id }, "The service key was rotated.", (data) => {
              setSecret({ label: "New service key", value: data.service_key });
              onChanged();
            })
          }
        >
          Rotate service key
        </button>
        <button
          type="button"
          class="danger"
          onClick={() =>
            void action.run<{ webhook_secret: string }>("/admin/sites/rotate-webhook-secret", { id: site.id }, "The webhook secret was rotated.", (data) => {
              setSecret({ label: "New webhook secret", value: data.webhook_secret });
              onChanged();
            })
          }
        >
          Rotate webhook secret
        </button>
      </div>
      {action.notice}
      {secret && <Secret {...secret} />}
      {editing && (
        <SiteForm
          site={site}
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

export function Sites() {
  const sites = useLoad<AdminSite[]>("/admin/sites");
  const [creating, setCreating] = useState(false);
  return (
    <section>
      <h2>Sites</h2>
      <p class="muted">Rotating a key or secret takes effect at once. The site must be given the new value.</p>
      <button type="button" class="primary" onClick={() => setCreating(!creating)}>
        {creating ? "Close" : "New site"}
      </button>
      {creating && (
        <SiteForm
          onCancel={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            void sites.reload();
          }}
        />
      )}
      {sites.error && (
        <p class="error" role="alert">
          {sites.error}
        </p>
      )}
      <ul class="list">
        {sites.data?.map((site) => (
          <SiteRow key={site.id} site={site} onChanged={() => void sites.reload()} />
        ))}
      </ul>
    </section>
  );
}
