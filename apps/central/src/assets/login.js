import { t } from "./i18n.js";
import { busy, call, currentUser, hasHashFlag, oauthQuery, show } from "./api.js";
import { signInWithPasskey } from "./passkey.js";
import { finishSignIn, showSignedIn } from "./session.js";

const query = oauthQuery ? { oauth_query: oauthQuery } : {};
const $ = (id) => document.getElementById(id);

const steps = { password: $("password-step"), code: $("code-step"), done: $("done-step") };

const messages = {
  wrongLogin: t("wrongLogin"),
  tooMany: t("tooMany"),
  unknown: t("genericError"),
  invalidCode: t("invalidCode"),
  email: t("emailMissing"),
  password: t("passwordMissing"),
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
  event.currentTarget.setAttribute("aria-label", visible ? t("hidePassword") : t("showPassword"));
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
  $("code-description").textContent = recoveryCode ? t("recoveryDescription") : t("codeDescription");
  $("code-label").textContent = recoveryCode ? t("recoveryCode") : t("code");
  $("code").inputMode = recoveryCode ? "text" : "numeric";
  $("code").autocomplete = recoveryCode ? "off" : "one-time-code";
  if (recoveryCode) $("code").removeAttribute("maxlength");
  else $("code").maxLength = 6;
  $("switch-code").textContent = recoveryCode ? t("useApp") : t("useRecovery");
  $("code").focus();
});

$("passkey").addEventListener("click", () => submit($("passkey"), "password", signInWithPasskey));

// Providers come back to this page, which then has to know that the visitor was going to the dashboard.
const toDashboard = ["dashboard", "dashboard-reauth", "dashboard-return"].some(hasHashFlag);
// The authorization request is kept, for the code step of an account with 2FA.
const loginURL = oauthQuery ? `${location.origin}/login?${oauthQuery}` : "/login";
const callbackURL = toDashboard ? `${location.origin}/login#dashboard-return` : loginURL;

for (const button of document.querySelectorAll("[data-provider]")) {
  button.addEventListener("click", () => {
    const provider = button.dataset.provider;
    submit(button, "password", () => call("/sign-in/social", { body: { provider, callbackURL, ...query } }));
  });
}

// A social sign-in of an account with 2FA comes back here without a session, to ask for the code.
const needsCode = hasHashFlag("two-factor");
const user = needsCode || hasHashFlag("dashboard-reauth") ? null : await currentUser();
if (needsCode) {
  showStep("code");
} else if (user && hasHashFlag("dashboard-return")) {
  location.assign("/dashboard");
} else if (user) {
  showStep("done");
  showSignedIn(user, options);
} else {
  showStep("password");
}
