// Errors that have no page of their own land here, with the code in `error`. The website sends
// them on from the home page, where Better Auth puts them (`onAPIError.errorURL`).
// Only our own text is shown: `error_description` comes from the URL, so anyone could write it.

const appNotAllowed = "This app isn't allowed to sign in with Osthelia ID.";
const badRequest = "The app sent a sign-in request that Osthelia ID can't handle.";

const messages = {
  invalid_redirect: "The app asked to send you back to an address it hasn't registered, so Osthelia ID stopped here.",
  invalid_client: appNotAllowed,
  client_disabled: appNotAllowed,
  unauthorized_client: appNotAllowed,
  invalid_request: badRequest,
  invalid_scope: badRequest,
  unsupported_response_type: badRequest,
  unsupported_prompt_select_account: badRequest,
  access_denied: "Access was denied.",
};

const code = new URLSearchParams(location.search).get("error");
if (code) {
  document.getElementById("error").textContent = Object.hasOwn(messages, code) ? messages[code] : "Please go back and try again.";
  document.getElementById("error-card").hidden = false;
}
