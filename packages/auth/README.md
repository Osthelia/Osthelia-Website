# @osthelia/auth

Sign-in, sessions and account building blocks for Osthelia websites.

Entry points: `@osthelia/auth/next`, `/client`, `/react` and `/server`.

## Webhooks

`webhookHandler()` from `@osthelia/auth/server` checks each delivery's signature and timestamp, refuses bodies over
1 MiB and runs each delivery at most once. Repeats are only detected within one process: a site with several instances
can receive the same delivery once per instance, so its handlers must be safe to run again.

Each handler gets the event's `data` and the whole event. Its `occurred_at` (ISO 8601, milliseconds) is when the
change happened and stays the same on retries, so a handler can skip a snapshot older than the last one it applied.
Changes made in the same request can share a millisecond.

## Social sign-in and two-factor authentication

A social sign-in of an account with 2FA signs nobody in: the browser lands on the site's `login` page (from
`page_urls`, else `/login`) with `#two-factor` in the URL. `useSignIn()` reads it and starts at the `twoFactor` step,
so that page must use it.

## Email changes and linked accounts

`changeEmail` and `linkSocial` need the `password` or a two-factor `code`, else they answer
`REAUTHENTICATION_REQUIRED`. Accounts with neither must have signed in within the last 10 minutes, else
`SESSION_NOT_FRESH`. A confirmed address approves an email change before the new one gets its link.

`setPassword`, for accounts without one, takes a two-factor `code` when they have 2FA, else needs a sign-in from the last
10 minutes.

Adding a passkey needs the same: pass `password` or `code` to `usePasskeys().add` or
`usePasskeyResetNotice().addPasskey`. With the plain client, call `account.confirm` before `passkey.addPasskey`.

## Organizations

`createOstheliaServer()` from `@osthelia/auth/server` changes organizations with the site's service key, and
throws an `OstheliaError` with the contract error code.

| Call                                                | Scope                   |
| --------------------------------------------------- | ----------------------- |
| `organizations.search(query)`                       | `organizations:read`    |
| `organizations.get(id)`                             | `organizations:read`    |
| `organizations.create(organization)`                | `organizations:create`  |
| `organizations.attach(id, ownerUserId)`             | `organizations:create`  |
| `organizations.claim(id, claim)`                    | `organizations:create`  |
| `organizations.remove(id)`                          | `organizations:delete`  |
| `organizations.update(id, fields)`                  | `organizations:update`  |
| `organizations.addMember(id, userId, role)`         | `organizations:members` |
| `organizations.updateMemberRole(id, userId, role)`  | `organizations:members` |
| `organizations.removeMember(id, userId)`            | `organizations:members` |
| `organizations.createRole(id, name)`                | `organizations:members` |
| `organizations.renameRole(id, roleId, name)`        | `organizations:members` |
| `organizations.deleteRole(id, roleId)`              | `organizations:members` |
| `organizations.setMemberRoles(id, userId, roleIds)` | `organizations:members` |

- An organization shares its name, logos, socials, members and custom roles. What a role permits is up to each site.
- A site only reaches, and only gets webhooks for, the organizations that are on it. Removing one from its last site
  deletes it.
- Members are `owner` or `member`. Removing the last owner, or making them a member, throws
  `ORGANIZATION_OWNERSHIP_REQUIRED`.
- An organization without members waits to be claimed; an Osthelia admin decides the claims. Only a site with the
  `organizations:unclaimed` scope can create one, give it its first owner, and keeps it when its last owner deletes
  their account.

## Routing

```ts
// next.config.ts
import { withOsthelia } from "@osthelia/auth/next";

export default withOsthelia(nextConfig, {
  internalUrl: process.env.OSTHELIA_ID_INTERNAL_URL,
});
```

This forwards `/o-id/*` on the site's own domain to Osthelia ID and keeps the browser's host (as `x-forwarded-host`). Rewrites already in `nextConfig` are kept.

The CDN in front of the site must never cache `/o-id/*` and must pass cookies and headers through unchanged.
