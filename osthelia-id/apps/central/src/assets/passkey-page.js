import { busy, currentUser, show } from "./api.js";
import { signInWithPasskey } from "./passkey.js";
import { finishSignIn, showSignedIn } from "./session.js";

const $ = (id) => document.getElementById(id);
const error = $("error");

function showStep(name) {
  $("passkey-step").hidden = name !== "passkey";
  $("done-step").hidden = name !== "done";
  show(error, "");
}

const options = { onSignOut: () => showStep("passkey") };

$("passkey").addEventListener("click", async () => {
  show(error, "");
  const { data, error: message } = await busy([$("passkey")], signInWithPasskey);
  if (message) return show(error, message);
  showStep("done");
  await finishSignIn(data, options);
});

const user = await currentUser();
if (user) {
  showStep("done");
  showSignedIn(user, options);
} else {
  showStep("passkey");
}
