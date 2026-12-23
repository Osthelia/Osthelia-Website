---
"@osthelia/auth": minor
---

Add `verifyAccessToken(token, { audience })`: checks an Osthelia ID access token for the site's own API and returns its claims, or null. The issuer's keys come from Osthelia ID with the service key.
