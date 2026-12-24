# Osthelia ID

The login and account API behind Osthelia websites. It is a server of its own, next to the Osthelia website (`../web` in
this repository). The website contains the dashboard, serves the login pages (`../central`), and forwards
`/o-id/*` and the OpenID discovery addresses to this server.

It is a workspace of this repository: `npm install` in the root installs everything. Commands below run in this folder and
paths start here, unless they say root.

## Layout

| Path                      | Contents                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `src`                     | The API server (TypeScript, Hono on Node)                                                  |
| `../../packages/contract` | Error codes and types shared by the server and `@osthelia/auth`; internal, never published |
| `../../packages/auth`     | `@osthelia/auth`, the only published package; bundles the contract                         |
| `../../examples/site`     | Example Next.js site and its end-to-end tests; private, never shipped (see its README)     |

## Requirements

Node 26 (see `.nvmrc`). Docker for the database and the image.

## Development

```bash
npm install
cp .env.example .env
docker compose up --detach --wait
npm run db:migrate
npm run db:seed
npm run dev
```

Or run everything in Docker (database, migrations, seed and server), from the root of the repository:

```bash
docker compose up --detach --build --wait osthelia-id
```

Sign in with `admin@osthelia.localhost` and `local-development-only`, no 2FA is asked. This stack has its own database and
uses the ports of the commands above, so stop those first (`docker compose --file apps/osthelia-id/compose.yaml down`).
Values of `.env` override those of `.env.example`. `docker compose down --volumes` in the root deletes the data, website database included.

The login pages and the dashboard come from the website: set `OSTHELIA_ID_INTERNAL_URL=http://localhost:3003` in
`../web/.env.local`, run `npm run dev` in the root of the repository as well and open `http://localhost:3000/login`.

| Command             | What it does                                                                      |
| ------------------- | --------------------------------------------------------------------------------- |
| `npm run dev`       | Server with reload on change                                                      |
| `npm test`          | Tests of the server                                                               |
| `npm run typecheck` | Type check of the server                                                          |
| `npm run build`     | Compile the server. Build the contract first: `npm run build` in the root does so |

In the root, `npm run check` lints, type checks and tests the whole repository, `npm run lint` fixes what can be fixed and
`npm run e2e` runs the end-to-end tests of the example site.

Tests need the database from `compose.yaml` to be running. They create and drop their own databases in it.

## Releasing `@osthelia/auth`

Only `packages/auth` is published, with Changesets. Everything else stays private. These commands run in the root.

1. In a pull request that changes the package, run `npm run changeset` and commit the generated file.
2. To release, run `npx --yes @changesets/cli@3.2.0 version`, review the version and changelog, and commit them.
3. Run `npm run release` (builds the package, then publishes it to npm).

CI builds the package, runs `npm pack --dry-run` and `npm run check:pack --workspace=packages/auth`, which packs it and checks that the contract's code and types are inside and that nothing imports the contract package or Better Auth.

## Database

PostgreSQL with Drizzle. The tables are in `src/db/schema`, the migrations in `migrations`.

| Command              | What it does                                                         |
| -------------------- | -------------------------------------------------------------------- |
| `npm run db:migrate` | Apply pending migrations                                             |
| `npm run db:seed`    | Two sites and the admin `admin@osthelia.localhost` (local only)      |
| `npm run db:reset`   | Drop everything and migrate again (local only); this is the rollback |

In the image, migrate with `node apps/osthelia-id/dist/db/migrate.js`.

To make the first Osthelia admin, run `npm run admin:grant -- <userId>` (in the image: `node apps/osthelia-id/dist/scripts/grant-osthelia-admin.js <userId>`). Later admins are added through the admin API. Both refuse an account without 2FA or a passkey. The admin API only answers on the central host, to admins whose session was signed in with 2FA or a passkey.

## Account protection

- A social sign-in of an account with 2FA creates no session: it goes to the login page with `#two-factor`, which asks
  for the code. Trusted devices skip it, as after a password.
- `/change-email` and `/link-social` take the `password` or a two-factor `code`. Accounts with neither need a sign-in
  from the last 10 minutes. A confirmed address approves an email change before the new one gets its link.
- `/set-password`, for accounts without a password, takes a two-factor `code` when they have 2FA, else a sign-in from
  the last 10 minutes. The email must be confirmed.
- Adding a passkey takes the same, sent to `/account/confirm` first. It holds for 5 minutes, for that session only.
- OAuth tokens, `offline_access` included, end with the sessions: password reset or change, signing out everywhere,
  revoked sessions, email change and admin revocation.
- Password sign-in is blocked for 15 minutes after 10 failures from one client, or 100 on one account.
  Locks are always temporary: refused attempts don't extend them.

## Importing GC-Stats accounts

`npm run import:gcs` copies the accounts and organizations of GC-Stats, accounts with the same IDs and organizations with a new UUID (their number stays in `legacy_id`), and turns its global roles into
groups (`gc-stats:<role>`). It reads the GC-Stats database
without writing to it, and needs `GCS_DATABASE_URL` and `GCS_AUTH_SECRET` (its `AUTH_SECRET`) next to the usual
`DATABASE_URL`, `BETTER_AUTH_SECRET` and `CENTRAL_URL`. The site `gc-stats` must exist.

| Command                                  | What it does                                                                           |
| ---------------------------------------- | -------------------------------------------------------------------------------------- |
| `npm run import:gcs`                     | Dry run: prints the report, writes nothing                                             |
| `npm run import:gcs -- --apply`          | Imports, unless the report lists a problem                                             |
| `npm run import:gcs -- --apply --notify` | Imports, then emails the accounts whose username changed or was made up (needs Resend) |
| `npm run import:gcs -- --verify`         | Compares GC-Stats with Osthelia ID field by field, writes nothing                      |

In the image, run `node apps/osthelia-id/dist/scripts/import-gc-stats.js`. Running it again skips what was already
imported, including accounts and organizations deleted since, and `--notify` emails each account only once. It needs `--apply`. Passkeys and sessions are not copied,
and of the provider tokens only Discord's, so the server membership check works without a new sign-in.

Run `--verify` right after `--apply`, before anyone signs in, since sign-ins change what it compares. It passes with no
mismatch, and checks the 2FA secrets and backup codes too. `--sample-logins <file>` (a JSON list of `{ "email",
"password" }`) also tries those passwords against the imported ones, without changing them. Imported accounts
count as having had a verified email, so confirming one after the move keeps its 2FA and linked accounts. The
exception is a password account that never confirmed its address: confirming it, or resetting its password, removes
them, since anyone could have registered it. Accounts
without a username get one made from the name or email, as on a social sign-up.

To change the schema:

1. For Better Auth tables in `auth.ts`, edit `src/auth/options.ts` and run `npm run db:auth-schema`. Restore the `$defaultFn` on `organization.id` and the unique index on `account(provider_id, account_id)`. Our own tables are in `app.ts`.
2. Run `npm run db:generate` and commit the new migration.

## Configuration

Environment variables, listed in `.env.example`.

| Variable                                     | Default           | Meaning                                                                                                                         |
| -------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                       | `3000`            | Port the server listens on                                                                                                      |
| `INTERNAL_PORT`                              | `3003`            | Private listener for site servers, including their /o-id rewrites                                                               |
| `INTERNAL_HOST`                              | see meaning       | Address of the private listener: `0.0.0.0` in production, else `127.0.0.1`                                                      |
| `DATABASE_URL`                               | none              | PostgreSQL connection string                                                                                                    |
| `BETTER_AUTH_SECRET`                         | none              | Secret for signing cookies and tokens, at least 32 random characters                                                            |
| `CENTRAL_URL`                                | none              | The central host, such as `https://osthelia.org`: website, login, `/dashboard` and OIDC issuer. Its protocol is used for every host |
| `PASSKEY_RP_ID`                              | none              | The passkey domain (WebAuthn RP ID), such as `osthelia.org`. Must be the central host or a parent of it                         |
| `TRUSTED_PROXIES`                            | `127.0.0.0/8,::1` | IP addresses or CIDR ranges whose `X-Forwarded-*` headers are trusted: the sites' rewrites and the ingress                      |
| `CRON_SECRET`                                | none              | Bearer token of the housekeeping CronJobs, at least 32 random characters                                                        |
| `SESSION_UPGRADE_UNTIL`                      | none              | Until when sites may exchange their old login cookies for sessions, such as `2027-02-01T00:00:00Z`. Off when unset or past          |
| `RESEND_API_KEY`                             | none              | Resend API key for account emails. Required in production; without it, emails are printed to the console                        |
| `OSTHELIA_TERMS_URL`, `OSTHELIA_PRIVACY_URL` | none              | Links to the terms and privacy policy, shown on the login pages. Required in production; locally set both or neither            |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | none              | Discord login. Set both to enable it; the same goes for `TWITCH_*` and `TWITTER_*`                                              |
| `DEV_OPTIONAL_ADMIN_2FA`                     | `false`           | Local development: admins need no 2FA. Refused in production and on a public central host                                       |
| `SEED_ADMIN_PASSWORD`                        | none              | Local development: password of the seeded admin                                                                                 |

The server reads the hosts it answers on from the `site` table at startup, plus the central host. Restart it after adding a site.

## Image

```bash
docker build --tag osthelia-id --file Dockerfile ../..
```

```bash
docker run --rm --network host --env-file .env osthelia-id node apps/osthelia-id/dist/db/migrate.js
```

```bash
docker run --rm --network host --env-file .env osthelia-id
```

The image runs the compiled server with a 96 MB heap limit. It contains no pages; those are in the website's image.

## Internal API

No ingress route is needed: the website receives the traffic of the central host and
forwards it. If you add one, it may only lead to port 3000. Site servers, the Osthelia
website included, use port 3003 for both
`/o-id/*` rewrites and `/internal/*` calls. Locally the private listener binds to
127.0.0.1. In production apply [the network policy](k8s/network-policy.yaml)
in the server namespace with a policy-enforcing CNI. Label server pods
`app.kubernetes.io/name=osthelia-id`. Label the Traefik namespace and the Traefik
pods `osthelia.org/id-ingress=true` (with the Traefik Helm chart, through
`deployment.podLabels`): only they reach port 3000. Label both the authorized site
namespaces and their server pods `osthelia.org/id-client=true`: only they reach
port 3003. Keep each label off every other pod and namespace. Kubelet probes come
from the node, which most CNIs let through; allow the node addresses if yours
does not. Check for other policies granting access, since rules are additive.
Update the policy if the ports change.

Generate a separate random service key per site with `openssl rand -hex 32`.
Store the key in the site's server secrets and its lowercase SHA-256 hex digest
(without a trailing newline in the input) in `site.service_key_hash`. Grant only
the required entries in `site.service_scopes`. Send `Authorization: Bearer <key>`
on internal calls. Key and scope changes take effect on the next request.

- `GET /internal/session` requires `sessions:read` and accepts the signed session
  cookie in `Cookie`. It returns a `SessionResponse` or JSON `null` when signed out.
- `GET /internal/jwks` needs any site's key and no scope. It returns `{ issuer, keys }`: the
  issuer and its public signing keys, for checking Osthelia ID access tokens for a site's own API.
- `POST /internal/profiles` requires `profiles:read` and accepts up to 100 user IDs.
- `POST /internal/users/:id/revoke-sessions` requires `sessions:revoke` and ends all
  of the user's sessions. It answers `USER_NOT_FOUND` for users who never used the site.
- `POST /internal/session-upgrade` (`{ user_id }`) requires `sessions:upgrade` and creates
  a session on the calling site, returned as `{ cookie: { name, value, expires_at } }`. It is
  for a site's move to Osthelia ID: the site checks its own old login cookie first. It answers
  `USER_NOT_FOUND` for users who never used the site, and `NOT_FOUND` outside
  `SESSION_UPGRADE_UNTIL`.
- `POST /internal/organizations/:id/members` (`{ user_id, role }`),
  `PATCH /internal/organizations/:id/members/:userId` (`{ role }`) and
  `DELETE /internal/organizations/:id/members/:userId` require `organizations:members`.
  They return the organization with its members, send the member webhooks and write the
  member's account activity. An organization with members always keeps an owner: removing
  or demoting its last owner answers `ORGANIZATION_OWNERSHIP_REQUIRED`. Naming the first owner of an organization that
  has just got one answers `ORGANIZATION_ALREADY_CLAIMED`.
- The other organization routes (search, create, attach, remove, claim, roles) are listed with
  their scopes in [`@osthelia/auth`](../../packages/auth/README.md). Pending claims are decided
  through `/o-id/admin/organization-claims`.

- `GET /internal/users/:id/discord?guild_id=` requires `discord:read`. It answers `{ discord_id, guild_member }`, to know
  who can get a Discord direct message. `guild_member` is null when it can't be told, for instance for a Discord account
  linked without the `guilds` scope. Tokens never leave this server, and the messages are sent by Osthelia Hub.
- `GET /internal/users/:id/discord/guilds` requires `discord:read`. It answers `{ discord_id, guilds }` with the servers and
  the user's permissions in each, cached for a minute. Both Discord routes answer `USER_NOT_FOUND` for users who never
  used the site.

- `GET /internal/users/:id/groups` requires `groups:read`. It answers `{ groups }` with the user's groups whose slug starts
  with the site's slug and `:`. Sites with the scope get the `user.groups_changed` webhook.

## Proxies

The server reads the host, protocol and client address of a request from
`X-Forwarded-Host`, `X-Forwarded-Proto` and `X-Forwarded-For`, but only when the
connection comes from an address in `TRUSTED_PROXIES`. From anyone else it drops
them and goes by the `Host` header and the connection's own address. Anyone who can
connect from a trusted address can claim any host and client address, which bypasses
the per-client rate limits and fills the activity log with made-up addresses. So:

- Set `TRUSTED_PROXIES` to the addresses of the Traefik pods and the site server
  pods, and nothing else. In practice that is the pod network's range, which is why
  the network policy above must only let Traefik and the site servers connect.
- Traefik must overwrite the `X-Forwarded-*` headers a client sends, never pass
  them on. That is its default: leave `forwardedHeaders.insecure` off and list in
  `forwardedHeaders.trustedIPs` only a load balancer in front of Traefik that sets
  the headers itself. Traefik then sets `X-Forwarded-For` to the client's address,
  and `X-Forwarded-Host` and `X-Forwarded-Proto` to what the client asked for.
- Each site's `/o-id` rewrite must set `X-Forwarded-Host` to the site's own host and
  `X-Forwarded-Proto` to its protocol, as Traefik sent them or from the site's
  configuration. It must not pass on an `X-Forwarded-Host` that came from anywhere
  else. It must pass on `X-Forwarded-For` as Traefik sent it, or with the address
  it received the request from added at the end, never replace it with something
  the client sent.

The client is the last `X-Forwarded-For` address that is not in `TRUSTED_PROXIES`,
or the first one when all of them are. A request from a trusted address with
forwarded headers but no valid client address in `X-Forwarded-For` is refused with
`400 MISSING_CLIENT_ADDRESS`: otherwise every client behind that proxy would share
one rate limit. A request from a trusted address without any forwarded headers is
taken as that address's own.
