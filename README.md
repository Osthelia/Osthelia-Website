> [!CAUTION]
> This repo is currently not made for public usage

The website is under rework, the current dashboard is **NOT AUTHENTICATED**

## Osthelia ID

The login of the Osthelia websites. Its parts in this repository:

| Path | Contents |
| --- | --- |
| `apps/osthelia-id` | The API, a server with its own packages, database and image ([README](apps/osthelia-id/README.md)) |
| `apps/central` | The login, consent, passkey and error pages (plain HTML and JS) |
| `apps/admin` | The admin app at `/admin` |

`npm run dev` and `npm run build` build the pages and the admin app into `apps/web/public`. They are served under a strict
security policy (`apps/web/osthelia-id.mjs`). `/o-id` and the OpenID discovery addresses are forwarded to the API at
`OSTHELIA_ID_INTERNAL_URL`.
