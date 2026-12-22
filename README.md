> [!CAUTION]
> This repo is currently not made for public usage

The website is under rework. The dashboard (`/dashboard`) is for Osthelia admins signed in with two-factor authentication
or a passkey.

## Osthelia ID

The login of the Osthelia websites. Its parts in this repository:

| Path | Contents |
| --- | --- |
| `apps/osthelia-id` | The API, a server with its own database and image, on Node 26 ([README](apps/osthelia-id/README.md)) |
| `packages/contract` | Error codes and types shared by the server, the dashboard and `@osthelia/auth` |
| `packages/auth` | `@osthelia/auth`, the package for the other Osthelia websites |
| `examples/site` | Example site and its end-to-end tests ([README](examples/site/README.md)) |
| `apps/central` | The login, consent, passkey and error pages (plain HTML and JS) |
| `apps/web` | The website and its dashboard, where accounts, sites and OAuth clients are managed |

`npm run dev` and `npm run build` build the pages into `apps/web/public`. They are served under a strict
security policy (`apps/web/osthelia-id.mjs`). `/o-id` and the OpenID discovery addresses are forwarded to the API at
`OSTHELIA_ID_INTERNAL_URL`.

`npm test` and `npm run check` need its database: `docker compose --file apps/osthelia-id/compose.yaml up --detach --wait`.
