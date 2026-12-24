---
"@osthelia/auth": minor
---

Add `upgradeSession(userId)`: while a site moves to Osthelia ID, it exchanges a valid login cookie of its own for an Osthelia ID session of the user. Needs the `sessions:upgrade` scope, and only works while Osthelia ID allows it.
