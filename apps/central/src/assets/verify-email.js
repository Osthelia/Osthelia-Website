import { call } from "./api.js";
import { handleForm } from "./form.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const token = params.get("token");

function showStep(name) {
  for (const step of ["confirmed", "approved", "resend", "sent"]) $(`${step}-step`).hidden = step !== name;
}

handleForm(
  $("resend-form"),
  ({ email }) => call("/send-verification-email", { body: { email, callbackURL: "/verify-email?done=1" } }),
  () => showStep("sent"),
);

/** Whether the old address is approving an email change, which only sends a link to the new one. Read, not checked. */
function isApproval(value) {
  try {
    return JSON.parse(atob(value.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"))).requestType === "change-email-confirmation";
  } catch {
    return false;
  }
}

if (token) {
  // The server handles the link, then comes back here with `done`, and `error` when it could not.
  const done = `/verify-email?done=${isApproval(token) ? "approved" : "1"}`;
  location.replace(`/o-id/verify-email?token=${encodeURIComponent(token)}&callbackURL=${encodeURIComponent(done)}`);
} else if (params.has("done") && !params.has("error")) {
  showStep(params.get("done") === "approved" ? "approved" : "confirmed");
} else {
  $("link-error").hidden = !params.has("error");
  showStep("resend");
}
