import { call, oauthQuery } from "./api.js";
import { handleForm } from "./form.js";
import { passwordToggle } from "./password.js";

const $ = (id) => document.getElementById(id);

// Keeps the authorization request of an app, so logging in resumes it.
if (oauthQuery) $("login-link").href = `/login?${oauthQuery}`;
passwordToggle();
handleForm(
  $("register-form"),
  (values) => call("/sign-up/email", { body: values }),
  () => {
    $("register-step").hidden = true;
    $("done-step").hidden = false;
  },
);
