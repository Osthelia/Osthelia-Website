import { call, oauthQuery } from "./api.js";

/**
 * Signs in with a passkey. Resolves to `{ data }` or `{ error }` like `call`.
 * The browser may show passkeys of this domain or, where it supports Related Origin Requests, of the sites.
 */
export async function signInWithPasskey() {
  if (!window.PublicKeyCredential?.parseRequestOptionsFromJSON) {
    return { error: "This browser can't sign in with a passkey. Use another sign-in method.", code: "PASSKEY_UNSUPPORTED" };
  }
  const options = await call("/passkey/generate-authenticate-options", { method: "GET" });
  if (options.error) return options;

  let credential;
  try {
    credential = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options.data) });
  } catch {
    return { error: "The passkey sign-in was cancelled." };
  }
  if (!credential) return { error: "The passkey sign-in was cancelled." };

  const { clientExtensionResults: _ignored, ...response } = credential.toJSON();
  return call("/passkey/verify-authentication", { body: { response, ...(oauthQuery && { oauth_query: oauthQuery }) } });
}
