import { t } from "./i18n.js";

const $ = (id) => document.getElementById(id);

/** Shows or hides the password with the eye button. */
export function passwordToggle() {
  $("toggle-password").addEventListener("click", (event) => {
    const visible = $("password").type === "password";
    $("password").type = visible ? "text" : "password";
    $("eye").hidden = visible;
    $("eye-off").hidden = !visible;
    event.currentTarget.setAttribute("aria-pressed", String(visible));
    event.currentTarget.setAttribute("aria-label", visible ? t("hidePassword") : t("showPassword"));
  });
}
