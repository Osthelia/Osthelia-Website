import { t } from "./i18n.js";

// The part of the URL after `?`. For a sign-in that began at an app it carries the signed authorization request,
// which every sign-in call sends back as `oauth_query` so the server can resume that request.
export const oauthQuery = location.search.slice(1);

/** Calls the Osthelia ID API of this host. Resolves to `{ data }` or `{ error, code }`; never throws. */
export async function call(path, { method = "POST", body } = {}) {
  try {
    const response = await fetch(`/o-id${path}`, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (response.ok) return { data };
    return { error: data?.message ?? data?.error_description ?? t("genericError"), code: data?.code, status: response.status };
  } catch {
    return { error: t("networkError") };
  }
}

/** The page of the website that sent the visitor here to sign in, if any. */
export const destination = () => ["dashboard", "profile"].find((page) => hasHashFlag(page) || hasHashFlag(`${page}-return`) || hasHashFlag(`${page}-reauth`));

/** Whether the hash of the URL carries `flag`. Several flags are joined with `&`. */
export const hasHashFlag = (flag) => location.hash.slice(1).split("&").includes(flag);

/** The signed-in user, or null. */
export async function currentUser() {
  const { data } = await call("/get-session", { method: "GET" });
  return data?.user ?? null;
}

/** Sends the browser on when the server answered with a redirect (the app's callback or the consent page). */
export function followRedirect(data) {
  if (typeof data?.url !== "string") return false;
  location.assign(data.url);
  return true;
}

export function show(element, message) {
  element.textContent = message;
  element.hidden = message === "";
}

/** Disables the controls while `task` runs. */
export async function busy(controls, task) {
  for (const control of controls) control.disabled = true;
  try {
    return await task();
  } finally {
    for (const control of controls) control.disabled = false;
  }
}
