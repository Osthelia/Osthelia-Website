import { busy, call, currentUser, followRedirect, hasHashFlag, oauthQuery, show } from "./api.js";

const $ = (id) => document.getElementById(id);

/** Resume authorization after sign-in. The server decides whether consent is required. */
export function showSignedIn(user, { onSignOut }) {
  $("who").textContent = user.name;
  $("continue").hidden = !oauthQuery;
  $("continue").onclick = () => location.assign(`/o-id/oauth2/authorize?${oauthQuery}`);
  $("sign-out").onclick = async () => {
    const { error } = await busy([$("sign-out")], () => call("/sign-out", { body: {} }));
    if (error) return show($("done-error"), error);
    onSignOut();
  };
  $("done-step").hidden = false;
}

export async function finishSignIn(data, options) {
  if (followRedirect(data)) return;
  // The dashboard sends signed-out visitors here with this hash.
  if (["dashboard", "dashboard-reauth", "dashboard-return"].some(hasHashFlag)) return location.assign("/dashboard");
  const user = await currentUser();
  if (user) showSignedIn(user, options);
}
