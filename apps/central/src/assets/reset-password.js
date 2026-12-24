import { call } from "./api.js";
import { handleForm } from "./form.js";
import { passwordToggle } from "./password.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const token = params.get("token");

function showStep(name) {
  for (const step of ["request", "sent", "choose", "done"]) $(`${step}-step`).hidden = step !== name;
}

if (token) {
  passwordToggle();
  handleForm(
    $("choose-form"),
    ({ password }) => call("/reset-password", { body: { newPassword: password, token } }),
    () => showStep("done"),
  );
  showStep("choose");
} else {
  handleForm(
    $("request-form"),
    ({ email }) => call("/request-password-reset", { body: { email } }),
    () => showStep("sent"),
  );
  showStep("request");
}
