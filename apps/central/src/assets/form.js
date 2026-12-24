import { t } from "./i18n.js";
import { busy, show } from "./api.js";

const $ = (id) => document.getElementById(id);
const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const checks = {
  name: (value) => (!value ? "nameMissing" : value.length > 255 ? "nameLong" : null),
  username: (value) =>
    !value ? "usernameMissing" : value.length < 3 ? "usernameShort" : value.length > 32 ? "usernameLong" : /^[\w-]+$/.test(value) ? null : "usernameInvalid",
  email: (value) => (!value ? "emailMissing" : isEmail(value) ? null : "invalidEmail"),
  password: (value) => (!value ? "passwordMissing" : value.length < 8 ? "passwordShort" : value.length > 128 ? "passwordLong" : null),
};

// What the server refused: the field it is about, and its text.
const refusals = {
  INVALID_EMAIL: ["email", "invalidEmail"],
  PASSWORD_TOO_SHORT: ["password", "passwordShort"],
  PASSWORD_TOO_LONG: ["password", "passwordLong"],
  USERNAME_IS_ALREADY_TAKEN: ["username", "usernameTaken"],
  USERNAME_TOO_SHORT: ["username", "usernameShort"],
  USERNAME_TOO_LONG: ["username", "usernameLong"],
  INVALID_USERNAME: ["username", "usernameInvalid"],
};

function fieldError(input, key) {
  show($(`${input.id}-error`), key ? t(key) : "");
  if (key) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

/** Checks the fields, sends them, and shows what was refused. `onSuccess` only runs for an accepted form. */
export function handleForm(form, send, onSuccess) {
  const inputs = [...form.querySelectorAll("input")];
  const button = form.querySelector('button[type="submit"]');
  const formError = form.querySelector("[data-form-error]");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    show(formError, "");
    // Passwords are sent as typed.
    const values = Object.fromEntries(inputs.map((input) => [input.id, input.id === "password" ? input.value : input.value.trim()]));
    let valid = true;
    for (const input of inputs) {
      const problem = checks[input.id](values[input.id]);
      fieldError(input, problem);
      if (problem) valid = false;
    }
    if (!valid) return;

    const label = button.textContent;
    button.textContent = "…";
    const result = await busy([...inputs, button], () => send(values));
    button.textContent = label;
    if (!result.error) return onSuccess();

    const [field, key] = refusals[result.code] ?? [];
    const input = inputs.find((candidate) => candidate.id === field);
    if (input) return fieldError(input, key);
    show(formError, result.code === "INVALID_TOKEN" ? t("invalidLink") : result.status === 429 ? t("tooMany") : t("genericError"));
  });
}
