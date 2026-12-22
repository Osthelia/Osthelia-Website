# Example site

A small Next.js site that uses `@osthelia/auth` the way a real Osthelia site does, and the end-to-end tests that run it
against Osthelia ID. It is private: never published and not part of the Docker image.

It renders every building block of `@osthelia/auth/react`, without styling: login (password, passkey, social buttons and
the two-factor step), register, password reset, email confirmation, the settings sections, the logout confirmation,
organization member management and the passkey reset notice. `/o-id` is forwarded to the server with `withOsthelia`, and
organizations are created through `@osthelia/auth/server`, as only a site's server may do that.

## Run the tests

Commands run in the root of the repository. You need Docker for the database (`docker compose --file apps/osthelia-id/compose.yaml up -d db`) and, once, the browser:

```sh
npm install
npm run e2e:install   # downloads Chromium for Playwright
npm run e2e           # builds @osthelia/auth, then runs the whole suite
```

`npm run e2e` starts everything it needs: the server from this checkout on port 3100 (internal port 3103) with its own
database `osthelia_e2e` in the compose database (created, reset, migrated and seeded each time, so development data stays
untouched), and the example site, built and started on port 3002. The browser reaches the site as
`http://osthelia.localhost:3002`, the seeded `osthelia` site. The first run builds the site and takes a minute longer.

To run part of the suite, use Playwright directly: `npm run e2e --workspace=examples/site -- auth.spec.ts`.

- **Emails** are not sent: the server prints them, and the tests read the confirmation, reset and invitation links from
  its log (`examples/site/.e2e/server.log`).
- **Accessibility** is checked with axe-core on every block, in each of its states (`e2e/accessibility.spec.ts`).
- **Passkeys** use a virtual authenticator of Chromium. The server's passkey domain for these tests is
  `osthelia.localhost`, because browsers refuse passkeys for the bare `localhost`.
- The tests send an `X-Forwarded-For` address, as the ingress does in production; the server refuses requests that come
  through a site without one.
- Reports and traces of failures are in `test-results/` and `playwright-report/`.

## Settings

| Variable           | Default                                                    | Meaning                                                 |
| ------------------ | ---------------------------------------------------------- | ------------------------------------------------------- |
| `E2E_SITE_URL`     | `http://osthelia.localhost:3002`                           | Where the browser reaches the site                      |
| `E2E_SERVER_PORT`  | `3100`                                                     | Public port of the server; the internal port is 3 above |
| `E2E_DATABASE_URL` | `postgres://osthelia:osthelia@127.0.0.1:5435/osthelia_e2e` | The database the tests reset; must be on this machine   |
| `E2E_SERVER_LOG`   | `examples/site/.e2e/server.log`                            | Where the server's output, and so the emails, go        |
| `E2E_SERVICE_KEY`  | a fixed test value                                         | The service key the server script gives the seeded site |

A server or site that already answers on its port is used as it is. That is how the same tests run against a server
started elsewhere, such as the one from another commit: start `node examples/site/scripts/e2e-server.ts` there, then run Playwright
here.

## Compatibility with older packages

The server stays compatible with every `@osthelia/auth` version that sites still use. `oldest-supported-version` names the
oldest one (`none` until the first release). The `compatibility` job in `.github/workflows/osthelia-id-e2e.yml` runs the example site and
tests of an older checkout against the server of the pull request:

- With a version named, the checkout is the release tag `@osthelia/auth@<version>` and the site installs that version
  from npm.
- With `none`, the checkout is the commit the pull request is based on, and the site installs the package built from it.

To run it locally, check out the older commit into a directory (for example `git worktree add ../old main`) and run
`npm run e2e:compat -- --old ../old` (add `--package @osthelia/auth@1.2.3` to install a published version instead). It does
nothing when the older checkout has no example site yet. To use it to check a server change, make the change in this
checkout and run the command against an older one.
