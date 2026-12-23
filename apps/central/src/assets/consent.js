import { t } from "./i18n.js";
import { busy, call, currentUser, followRedirect, oauthQuery, show } from "./api.js";

const $ = (id) => document.getElementById(id);
const error = $("error");

// What each scope means to the user. Scopes not listed here are shown as they are.
const scopeLabels = {
  openid: t("scopeOpenid"),
  profile: t("scopeProfile"),
  email: t("scopeEmail"),
  offline_access: t("scopeOffline"),
  // GC-Stats' API (its resource).
  linked_accounts: t("scopeLinkedAccounts"),
  player: t("scopePlayer"),
  teams: t("scopeTeams"),
  org: t("scopeOrg"),
  link_player: t("scopeLinkPlayer"),
  created_at: t("scopeCreatedAt"),
  sanctions: t("scopeSanctions"),
};

const params = new URLSearchParams(oauthQuery);
const clientId = params.get("client_id");

async function decide(accept) {
  show(error, "");
  const controls = [$("allow"), $("deny")];
  const { data, error: message } = await busy(controls, () => call("/oauth2/consent", { body: { accept, oauth_query: oauthQuery } }));
  if (message) return show(error, message);
  if (!followRedirect(data)) show(error, t("genericError"));
}

$("allow").addEventListener("click", () => decide(true));
$("deny").addEventListener("click", () => decide(false));

if (!clientId) {
  show(error, t("nothingToApprove"));
} else if (!(await currentUser())) {
  // The consent page is only reached with a session. Without one, start over from the login page.
  location.replace(`/login?${oauthQuery}`);
} else {
  const { data, error: message } = await call(`/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`, { method: "GET" });
  if (message) {
    show(error, message);
  } else {
    $("client").textContent = data?.client_name ?? data?.name ?? t("anApp");
    for (const scope of params.get("scope")?.split(" ").filter(Boolean) ?? []) {
      const item = document.createElement("li");
      item.textContent = scopeLabels[scope] ?? scope;
      $("scopes").append(item);
    }
    $("consent-step").hidden = false;
  }
}
