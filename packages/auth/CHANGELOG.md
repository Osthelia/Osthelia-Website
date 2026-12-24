# @osthelia/auth

## 1.0.2

Publishes what 1.0.1 announced: its package was built from older sources and has neither
`upgradeSession()` nor `verifyAccessToken()`. Use 1.0.2 instead.

- Add `upgradeSession(userId)`: while a site moves to Osthelia ID, it exchanges a valid login cookie of
  its own for an Osthelia ID session of the user. Needs the `sessions:upgrade` scope.
- Add `verifyAccessToken(token, { audience })`: checks an Osthelia ID access token for the site's own API.
- The session upgrade and the fetch of the issuer's keys give up after 2 seconds.

## 1.0.1
Add a session upgrade endpoint so GC-Stats users stay signed in at the
switch. It is off unless SESSION_UPGRADE_UNTIL is set.
Add upgradeSession() and verifyAccessToken() to @osthelia/auth
Add GET /internal/jwks, which serves the token keys to sites
Allow GC-Stats' own scopes, such as player and teams, with labels on
the consent page
GC-Stats import: keep 2FA and linked accounts for users with unverified
emails, generate missing usernames and email those users, and add
--verify to check the result

## 1.0.0

### Major Changes

- f207340: Adding a passkey, `changeEmail` and `linkSocial` now need the account's `password` or a two-factor `code`. `useSignIn` starts at the two-factor step after a social sign-in of an account with 2FA. `setPassword` now works and takes a `code`.

### Minor Changes

- f207340: Add `discord.membership(userId, guildId)` and `discord.guilds(userId)`: the linked Discord account of a user and its servers.
- f207340: Add `groups.ofUser(userId)` and the `onUserGroupsChanged` webhook handler, for the groups named after the site.
