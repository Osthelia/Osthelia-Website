# @osthelia/id-contract

Error codes and types of the Osthelia ID API.

```ts
import { ErrorCode, type SessionResponse, type WebhookEvent } from "@osthelia/id-contract";
```

- `ErrorCode`, `ApiError`: every `code` an API error can carry, including Better Auth's.
- `SessionResponse`, `Profile`, `Organization` and related types.
- `WebhookEvent`, `WebhookHeader` and the signing constants (Standard Webhooks).

Internal to this repo and never published: the server imports it, and `@osthelia/auth` bundles it into its build. Fields and codes are only added; changing or removing one needs a deprecation period and a major version of `@osthelia/auth`.
