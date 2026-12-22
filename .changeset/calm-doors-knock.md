---
"@osthelia/auth": minor
---

Adding a passkey, `changeEmail` and `linkSocial` now need the account's `password` or a two-factor `code`. `useSignIn` starts at the two-factor step after a social sign-in of an account with 2FA. `setPassword` now works and takes a `code`.
