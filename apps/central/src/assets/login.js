import { busy, call, currentUser, oauthQuery, show } from "./api.js";
import { signInWithPasskey } from "./passkey.js";
import { finishSignIn, showSignedIn } from "./session.js";

const query = oauthQuery ? { oauth_query: oauthQuery } : {};
const $ = (id) => document.getElementById(id);

const steps = { password: $("password-step"), code: $("code-step"), done: $("done-step") };

const messages = {
  wrongLogin: "Wrong email or password.",
  tooMany: "Too many attempts. Please wait a few minutes and try again.",
  unknown: "Something went wrong. Please try again.",
  invalidCode: "That code isn't valid. Please try again.",
  email: "Please enter your email address.",
  password: "Please enter a password.",
};

const knownCodes = {
  INVALID_EMAIL_OR_PASSWORD: messages.wrongLogin,
  RATE_LIMITED: messages.tooMany,
  INVALID_CODE: messages.invalidCode,
  INVALID_BACKUP_CODE: messages.invalidCode,
  PASSKEY_UNSUPPORTED: null,
};

/** Only unsupported passkeys use the browser message. */
const messageFor = ({ code, error }) => (code === "PASSKEY_UNSUPPORTED" ? error : (knownCodes[code] ?? messages.unknown));

const errors = { password: $("error"), code: $("code-error") };

function showStep(name) {
  for (const [key, element] of Object.entries(steps)) element.hidden = key !== name;
  clearErrors();
}

function clearErrors() {
  for (const id of ["error", "code-error", "email-error", "password-error"]) show($(id), "");
  for (const id of ["email", "password", "code"]) $(id).removeAttribute("aria-invalid");
}

async function pending(button, task) {
  const controls = steps.password.hidden ? steps.code.querySelectorAll("button, input") : steps.password.querySelectorAll("button, input");
  const label = button.querySelector("span") ?? button;
  const text = label.textContent;
  label.textContent = "…";
  try {
    return await busy(controls, task);
  } finally {
    label.textContent = text;
  }
}

const options = { onSignOut: () => showStep("password") };

async function submit(button, step, request) {
  clearErrors();
  const result = await pending(button, request);
  if (result.error) {
    show(errors[step], messageFor(result));
    if (step === "code") $("code").setAttribute("aria-invalid", "true");
    return;
  }
  if (result.data?.twoFactorRedirect) return showStep("code");
  showStep("done");
  await finishSignIn(result.data, options);
}

const passwordForm = $("password-form");
passwordForm.addEventListener("submit", (event) => {
  event.preventDefault();
  clearErrors();
  const email = $("email").value.trim();
  const password = $("password").value;
  if (!email) {
    $("email").setAttribute("aria-invalid", "true");
    show($("email-error"), messages.email);
  }
  if (!password) {
    $("password").setAttribute("aria-invalid", "true");
    show($("password-error"), messages.password);
  }
  if (!email || !password) return;
  submit($("submit"), "password", () => call("/sign-in/email", { body: { email, password, ...query } }));
});

$("toggle-password").addEventListener("click", (event) => {
  const visible = $("password").type === "password";
  $("password").type = visible ? "text" : "password";
  $("eye").hidden = visible;
  $("eye-off").hidden = !visible;
  event.currentTarget.setAttribute("aria-pressed", String(visible));
  event.currentTarget.setAttribute("aria-label", visible ? "Hide password" : "Show password");
});

let recoveryCode = false;
$("code-form").addEventListener("submit", (event) => {
  event.preventDefault();
  clearErrors();
  const code = $("code").value.trim();
  const path = recoveryCode ? "/two-factor/verify-backup-code" : "/two-factor/verify-totp";
  submit($("code-submit"), "code", () => call(path, { body: { code, ...query } }));
});

$("switch-code").addEventListener("click", () => {
  recoveryCode = !recoveryCode;
  clearErrors();
  $("code").value = "";
  $("code-description").textContent = recoveryCode ? "Enter one of your recovery codes." : "Enter the 6-digit code from your authenticator app.";
  $("code-label").textContent = recoveryCode ? "Recovery code" : "Code";
  $("code").inputMode = recoveryCode ? "text" : "numeric";
  $("code").autocomplete = recoveryCode ? "off" : "one-time-code";
  if (recoveryCode) $("code").removeAttribute("maxlength");
  else $("code").maxLength = 6;
  $("switch-code").textContent = recoveryCode ? "Use your authenticator app instead" : "Use a recovery code instead";
  $("code").focus();
});

$("passkey").addEventListener("click", () => submit($("passkey"), "password", signInWithPasskey));

for (const button of document.querySelectorAll("[data-provider]")) {
  button.addEventListener("click", () => {
    const provider = button.dataset.provider;
    submit(button, "password", () => call("/sign-in/social", { body: { provider, callbackURL: "/login", ...query } }));
  });
}

const user = await currentUser();
if (user) {
  showStep("done");
  showSignedIn(user, options);
} else {
  showStep("password");
}
