// Errors that have no page of their own land here, with the code in `error`. The website sends
// them on from the home page, where Better Auth puts them (`onAPIError.errorURL`).
// Only our own text is shown: `error_description` comes from the URL, so anyone could write it.

import { t } from "./i18n.js";

const appNotAllowed = t("appNotAllowed");
const badRequest = t("badRequest");

const messages = {
  invalid_redirect: t("invalidRedirect"),
  invalid_client: appNotAllowed,
  client_disabled: appNotAllowed,
  unauthorized_client: appNotAllowed,
  invalid_request: badRequest,
  invalid_scope: badRequest,
  unsupported_response_type: badRequest,
  unsupported_prompt_select_account: badRequest,
  access_denied: t("accessDenied"),
  client_group_required: t("clientGroupRequired"),
  client_two_factor_required: t("clientTwoFactorRequired"),
};

const code = new URLSearchParams(location.search).get("error");
if (code) {
  document.getElementById("error").textContent = Object.hasOwn(messages, code) ? messages[code] : t("goBack");
  document.getElementById("error-card").hidden = false;
}
