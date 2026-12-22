import { busy, call, currentUser, followRedirect, oauthQuery, show } from "./api.js";

const $ = (id) => document.getElementById(id);
const error = $("error");

// What each scope means to the user. Scopes not listed here are shown as they are.
const scopeLabels = {
  openid: "Know that it is you who signed in",
  profile: "See your name, username, pronouns, bio and picture",
  email: "See your email address",
  offline_access: "Stay signed in without asking you again",
};

const params = new URLSearchParams(oauthQuery);
const clientId = params.get("client_id");

async function decide(accept) {
  show(error, "");
  const controls = [$("allow"), $("deny")];
  const { data, error: message } = await busy(controls, () => call("/oauth2/consent", { body: { accept, oauth_query: oauthQuery } }));
  if (message) return show(error, message);
  if (!followRedirect(data)) show(error, "Something went wrong. Try again.");
}

$("allow").addEventListener("click", () => decide(true));
$("deny").addEventListener("click", () => decide(false));

if (!clientId) {
  show(error, "This page is opened by an app that wants to sign you in. Nothing to approve here.");
} else if (!(await currentUser())) {
  // The consent page is only reached with a session. Without one, start over from the login page.
  location.replace(`/login?${oauthQuery}`);
} else {
  const { data, error: message } = await call(`/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`, { method: "GET" });
  if (message) {
    show(error, message);
  } else {
    $("client").textContent = data?.client_name ?? data?.name ?? "An app";
    for (const scope of params.get("scope")?.split(" ").filter(Boolean) ?? []) {
      const item = document.createElement("li");
      item.textContent = scopeLabels[scope] ?? scope;
      $("scopes").append(item);
    }
    $("consent-step").hidden = false;
  }
}
