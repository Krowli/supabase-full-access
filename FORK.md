# Studio fork — self-hosted configuration pages

This is a fork of `supabase/supabase`, published as the standalone repository
`Krowli/supabase-full-access` and built from its `main` branch. It makes Supabase
Studio's configuration pages work on a self-hosted stack, where upstream hides them because there
is no hosted control plane to save a setting to.

It landed in two stages and this file is written in that order. Everything down to "Updating from
upstream" is **stage 1 — Authentication**: those pages, backed by files Studio renders into
GoTrue's config directory. **Stage 2 — Realtime, Storage, S3, the Data API and connection
pooling** has its own section below, with its own compose block to paste. Stage 2 builds on stage 1
and replaces none of it — the `studio-auth-state` volume is shared. **Explorer & Notebooks**, an
opt-in preview that needs no compose change, has a short section after stage 2.

Everything the fork adds lives under `apps/studio/`, plus this file and
`.github/workflows/studio-fork-publish.yml`.

## What this fork changes

Upstream Studio renders the Authentication settings pages only when `IS_PLATFORM` is true, and
its auth-config query refuses to run otherwise. Self-hosted the menu is down to the Users list
and a link out to database Policies. The fork un-hides those pages and gives them a backend that
writes GoTrue's own configuration files.

**The gate edits** — four small changes, each with a comment on the spot saying why:

| File                                                               | Change                                                                                                                      |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `apps/studio/data/auth/auth-config-query.ts`                       | Dropped `IS_PLATFORM` from the query's `enabled` condition, so the config is fetched self-hosted.                           |
| `apps/studio/components/layouts/AuthLayout/AuthLayout.utils.ts`    | `useGenerateAuthMenu` passes `isPlatform: true`, and treats passkeys as on unless the platform flag says otherwise.         |
| `apps/studio/components/interfaces/Auth/Hooks/AddHookDropdown.tsx` | Self-hosted, every hook definition counts as entitled. An entitlement is a hosted-plan allowance and there is no plan here. |
| `apps/studio/routes/project/$ref/auth/passkeys.tsx`                | Same passkey-flag treatment as the menu.                                                                                    |

**New backend** — `apps/studio/lib/api/self-hosted/auth-config/`:

| Module              | Owns                                                                                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `state.ts`          | Studio's record of what the UI changed: `auth-config.json`, written atomically at mode 0600.                                                                                                                |
| `render.ts`         | Rendering and atomically writing `99_studio.env` into GoTrue's config directory.                                                                                                                            |
| `defaults.ts`       | The value every one of GoTrue's 238 response keys takes when nothing has set it, and the 13 email template ids.                                                                                             |
| `keys.generated.ts` | The 243 platform config keys and their declared types, taken from `packages/api-types`.                                                                                                                     |
| `mapping.ts`        | Platform key → GoTrue env name, including the folded client-id lists, the email-template URLs and the negated `EXTERNAL_EMAIL_MAGIC_LINK_DISABLED` (written as `GOTRUE_EXTERNAL_EMAIL_MAGIC_LINK_ENABLED`). |
| `validate.ts`       | Refusal of any patch the running GoTrue would reject or misread.                                                                                                                                            |
| `index.ts`          | `getAuthConfig`, `updateAuthConfig`, `resetTemplate`, and `MIRRORED_ENV_KEYS`.                                                                                                                              |

Each module has a `*.test.ts` beside it.

**New API routes** under `apps/studio/routes/api/platform/auth/$ref/`, each with a test at the
matching path under `apps/studio/tests/routes/api/platform/auth/$ref/`:

| Route                            | Methods                                                    |
| -------------------------------- | ---------------------------------------------------------- |
| `config.ts`                      | `GET` the whole auth config, `PATCH` to change it          |
| `config/hooks.ts`                | `PATCH`, refusing any key that does not start with `HOOK_` |
| `templates/$template/content.ts` | `GET` one email template body as HTML                      |
| `templates/$template/reset.ts`   | `POST` to drop a customised template body and subject      |
| `validate/spam.ts`               | `POST`, always `{ rules: [] }`                             |

**Also modified:** `apps/studio/turbo.jsonc`, which has to name every environment variable the
build reads, and `apps/studio/routeTree.gen.ts`, regenerated by the TanStack generator.

## How it works

Studio keeps its own state file and renders GoTrue's configuration from it. GoTrue is never
read back for the current settings: keys in its config directory are sticky, and its running
config mixes container environment with every file in that directory, so there is nothing there
to read a single setting out of.

1. **A `GET` answers from three sources, in order.** What the UI has saved (`auth-config.json`),
   else the value GoTrue was started with (the `GOTRUE_*` variables named in `MIRRORED_ENV_KEYS`,
   mirrored into Studio's own container), else the recorded GoTrue default.
2. **A `PATCH` validates, records, and re-renders.** The patch is checked against the merged
   config, merged into `auth-config.json`, and the whole managed set is rendered to
   `99_studio.env` in the GoTrue config directory. Both files are written to a temporary name
   and renamed, so a watcher never sees a half-written file.
3. **GoTrue reloads on its own.** Started with `--config-dir /etc/gotrue`, it watches for changes
   to `*.env` files there and reloads after a grace period. The default grace period is 5 s and
   the reload ticker fires at most 1 s apart (`internal/conf/configuration.go:447`,
   `internal/reloader/reloader.go:24`), so a save is live within about 6 seconds.
4. **Config-dir files beat container environment.** GoTrue loads the directory with
   `godotenv.Overload` (`internal/conf/confload/confload.go:79`), which overwrites variables
   already in the environment. Files load in filename order, and `99_studio.env` sorts last.
5. **Email templates are served, not embedded.** GoTrue takes a URL for a template body, never
   the body itself, so `mapping.ts` writes
   `GOTRUE_MAILER_TEMPLATES_<ID>=$STUDIO_INTERNAL_URL/api/platform/auth/default/templates/<id>/content`
   and GoTrue fetches it over the compose network. A template with no custom body is written as
   an empty string, which is how GoTrue is told to go back to its built-in one.

Two rules of GoTrue's own that the renderer is built around:

- **Keys are sticky.** Removing a line from `99_studio.env` does not unset the value; it leaves
  the last one in force. So every managed key that has a value is emitted on every write.
- **An empty value breaks the whole reload** for an int, bool, float or duration field. Only the
  106 keys whose GoTrue field is string-typed are ever written as `KEY=""`; the rest are omitted
  when empty.

### Environment variables Studio reads

| Variable                            | Default                       | Used for                                                                                                                                                                             |
| ----------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GOTRUE_CONFIG_DIR`                 | `/etc/gotrue`                 | Where `99_studio.env` is written                                                                                                                                                     |
| `STUDIO_AUTH_STATE_DIR`             | `/var/lib/studio`             | Where `auth-config.json` is kept                                                                                                                                                     |
| `STUDIO_INTERNAL_URL`               | `http://supabase-studio:3000` | The base of the template URLs GoTrue fetches                                                                                                                                         |
| `SUPABASE_PUBLIC_URL`               | `''`                          | Builds each provider's `GOTRUE_EXTERNAL_<PROVIDER>_REDIRECT_URI`. Unset, no callback is written and whatever the auth container already has stands. Already set by the stock compose |
| the 20 names in `MIRRORED_ENV_KEYS` | —                             | What a `GET` answers with before anything has been saved                                                                                                                             |

## Coolify compose changes

Edit the Coolify Supabase service's compose file as follows. The two volumes are what carries
Studio's writes to GoTrue.

<!-- prettier-ignore -->
```yaml
volumes:                        # top level, next to the existing named volumes
  gotrue-config:
  studio-auth-state:

services:                       # the compose file's existing services block
  supabase-auth:
    command: ["auth", "--config-dir", "/etc/gotrue"]
    volumes:
      - gotrue-config:/etc/gotrue:ro
    environment:                # add to the existing list
      - GOTRUE_MAILER_TEMPLATE_RELOADING_ENABLED=true
      - GOTRUE_MAILER_TEMPLATE_MAX_AGE=1m

  supabase-studio:
    image: ghcr.io/krowli/supabase-full-access-studio:<tag>
    volumes:                    # add to the existing list
      - gotrue-config:/etc/gotrue
      - studio-auth-state:/var/lib/studio
    environment:                # add to the existing list
      - STUDIO_INTERNAL_URL=http://supabase-studio:3000
      - GOTRUE_CONFIG_DIR=/etc/gotrue
      - STUDIO_AUTH_STATE_DIR=/var/lib/studio
      - GOTRUE_SITE_URL=${GOTRUE_SITE_URL:-${SERVICE_URL_SUPABASEKONG}}
      - GOTRUE_URI_ALLOW_LIST=${ADDITIONAL_REDIRECT_URLS}
      - GOTRUE_DISABLE_SIGNUP=${DISABLE_SIGNUP:-false}
      - GOTRUE_JWT_EXP=${JWT_EXPIRY:-3600}
      - GOTRUE_EXTERNAL_EMAIL_ENABLED=${ENABLE_EMAIL_SIGNUP:-true}
      - GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=${ENABLE_ANONYMOUS_USERS:-false}
      - GOTRUE_MAILER_AUTOCONFIRM=${ENABLE_EMAIL_AUTOCONFIRM:-false}
      - GOTRUE_SMTP_ADMIN_EMAIL=${SMTP_ADMIN_EMAIL}
      - GOTRUE_SMTP_HOST=${SMTP_HOST}
      - GOTRUE_SMTP_PORT=${SMTP_PORT:-587}
      - GOTRUE_SMTP_USER=${SMTP_USER}
      - GOTRUE_SMTP_PASS=${SMTP_PASS}
      - GOTRUE_SMTP_SENDER_NAME=${SMTP_SENDER_NAME}
      - GOTRUE_EXTERNAL_PHONE_ENABLED=${ENABLE_PHONE_SIGNUP:-true}
      - GOTRUE_SMS_AUTOCONFIRM=${ENABLE_PHONE_AUTOCONFIRM:-true}
      - GOTRUE_MAILER_SUBJECTS_CONFIRMATION=${MAILER_SUBJECTS_CONFIRMATION}
      - GOTRUE_MAILER_SUBJECTS_RECOVERY=${MAILER_SUBJECTS_RECOVERY}
      - GOTRUE_MAILER_SUBJECTS_MAGIC_LINK=${MAILER_SUBJECTS_MAGIC_LINK}
      - GOTRUE_MAILER_SUBJECTS_EMAIL_CHANGE=${MAILER_SUBJECTS_EMAIL_CHANGE}
      - GOTRUE_MAILER_SUBJECTS_INVITE=${MAILER_SUBJECTS_INVITE}
      - ENABLED_FEATURES_AUTHENTICATION_THIRD_PARTY_AUTH=false
```

The block is written list-style (`- KEY=value`), which is the form the Coolify Supabase template
uses. If the compose you are editing writes `environment:` as a mapping instead, convert these
lines to `KEY: value` form — never mix the two styles under one service, because YAML will not
parse a block that is half list and half mapping.

The compose file in `deploy/coolify/` also swaps one image the Coolify template still uses:
`minio-createbucket` runs on `ghcr.io/coollabsio/minio` instead of `quay.io/minio/mc`, which
now answers `401 UNAUTHORIZED` to anonymous pulls. A server that already has the old image
cached keeps working; a new one fails to start the whole service until this is changed.

Notes on three of these:

- `gotrue-config` is mounted read-only into `supabase-auth` and read-write into
  `supabase-studio`. Studio is the only writer.
- `GOTRUE_MAILER_TEMPLATE_RELOADING_ENABLED` and `GOTRUE_MAILER_TEMPLATE_MAX_AGE` make GoTrue
  re-fetch a template in the background rather than caching it for its default 10 minutes
  (`internal/conf/configuration.go:680,687`). Without them an edited email template keeps
  sending the old copy for up to ten minutes.
- `ENABLED_FEATURES_AUTHENTICATION_THIRD_PARTY_AUTH` turns off the Third-Party Auth page, which
  this fork does not support. The name is derived by
  `packages/common/enabled-features/overrides.ts` from the feature key
  `authentication:third_party_auth`: uppercase it, replace every non-alphanumeric character with
  `_`, and prefix `ENABLED_FEATURES_`.

`SUPABASE_PUBLIC_URL` is already in the stock Supabase compose's studio service, so it needs no
new line here.

## Verifying a deployment

**At boot**, `supabase-auth` logs that the watcher started:

```
starting configuration reloader
```

**After a save in the dashboard**, within about six seconds:

```
reloading api with new configuration
```

**When a value is rejected**, the old configuration stays live and nothing breaks:

```
reloader: error loading config
```

(The three strings are at `cmd/serve_cmd.go:118`, `cmd/serve_cmd.go:131` and
`internal/reloader/reloader.go:161` in the GoTrue source.)

**Read what Studio actually wrote:**

```bash
docker exec <auth-container> cat /etc/gotrue/99_studio.env
```

**Check that a bad value fails safe.** This is the one test worth running by hand, because the
whole design rests on a rejected reload leaving the running config alone. Write a line GoTrue
cannot parse into the file, from the Studio container (the auth container mounts it read-only):

```bash
docker exec <studio-container> sh -c "echo 'GOTRUE_JWT_EXP=\"\"' >> /etc/gotrue/99_studio.env"
```

`GOTRUE_JWT_EXP` is an integer field, and an empty value fails the parse for the whole directory.

Expected: `reloader: error loading config` in the auth log, and logging in still works on the old
configuration. To undo it, save anything in the dashboard — `99_studio.env` is rendered whole from
Studio's state and replaced by a rename, so the hand-added line is gone and the next log line is
`reloading api with new configuration`. Confirm with the `cat` above.

## Known limitations

- **Overview and Third-Party Auth are not supported.** Overview is behind the `authOverviewPage`
  feature flag, and no flag service answers self-hosted, so it stays hidden on its own.
  Third-Party Auth has to be turned off explicitly with the
  `ENABLED_FEATURES_AUTHENTICATION_THIRD_PARTY_AUTH=false` line above.
- **OAuth Server, OAuth Apps and custom OAuth providers are unverified.** Those pages talk to
  the project's own GoTrue admin API rather than to anything this fork wrote, and they need
  `OAUTH_SERVER_ENABLED` and `CUSTOM_OAUTH_ENABLED` set in the config. Whether
  `supabase/gotrue:v2.186.0` serves those admin endpoints has not been checked on a live stack.
  If the pages error, bump the auth image to the version the official compose pins,
  `supabase/gotrue:v2.196.0` (`docker/docker-compose.yml:111`), and Restart.
- **Turning a session limit back off needs a Restart.** GoTrue keys are sticky, so clearing
  `SESSIONS_TIMEBOX` or `SESSIONS_INACTIVITY_TIMEOUT` after enabling them does not unset the
  value in the running process. Restart `supabase-auth` after disabling either.
- **The UI wins over Coolify.** A value saved in the dashboard is written to `99_studio.env`,
  which overrides the same variable set in the compose file. Changing it in Coolify afterwards
  will look like it did nothing.
- **Clearing a value in the dashboard clears it for good, not back to Coolify.** Emptying a field
  the compose file also sets — turning SMTP off, say, while `GOTRUE_SMTP_HOST` is in the compose
  environment — records the clearing rather than forgetting the setting, and `99_studio.env`
  carries `GOTRUE_SMTP_HOST=""`. The compose value does not answer again. To bring it back, either
  set the value in the dashboard, or delete `auth-config.json` from the `studio-auth-state`
  volume, which discards every dashboard change at once. Only text settings clear all the way
  through: a number or a toggle cleared from the dashboard reads as cleared there but keeps its last
  value in GoTrue until `supabase-auth` is restarted, because in a GoTrue field that is not a string
  neither an empty value nor a `0` can stand for "unset".
- **OAuth callbacks need `SUPABASE_PUBLIC_URL` on the Studio container.** Without it Studio writes
  no `GOTRUE_EXTERNAL_<PROVIDER>_REDIRECT_URI` at all, and GoTrue refuses the sign-in with
  `missing redirect URI` unless the auth container's own environment supplies one. The stock
  Supabase compose already sets `SUPABASE_PUBLIC_URL`; a stripped-down compose may not.
- **SAML cannot be turned on from the dashboard.** GoTrue demands `GOTRUE_SAML_PRIVATE_KEY` the
  moment SAML is enabled (`internal/conf/saml.go:45`), and that is not a key in the config
  contract, so nothing the dashboard sends can supply one. Saving the toggle is refused with a
  message saying as much; writing it anyway would fail the reload and then crash-loop
  `supabase-auth` on its next restart. To run SAML, put the private key in the auth container's
  environment and enable it there.
- **Email template URLs set in Coolify stop applying after the first save.** The
  `GOTRUE_MAILER_TEMPLATES_*` variables are deliberately not mirrored — GoTrue holds a template as
  a URL and the dashboard holds it as a body, so there is nothing there to read one out of — and
  every template the dashboard has not customised is written as `=""`, which is how GoTrue is told
  to use its built-in copy. A template URL set in the compose file is therefore overridden by the
  first save from the dashboard. Manage templates from the dashboard instead.
- **The `MFA_ALLOW_LOW_AAL` toggle is stored but never applied.** The platform types it a boolean
  and GoTrue's `GOTRUE_SESSIONS_ALLOW_LOW_AAL` is a duration, so there is no honest translation
  from the one to the other. The switch round-trips in the UI and reaches no GoTrue field.
- **`SMS_TEST_OTP` and `SMS_TEST_OTP_VALID_UNTIL` cannot be cleared through the file.** GoTrue
  reads them as a map and a timestamp, and an empty value for either fails the whole reload, so
  clearing one drops the key instead of writing it — and a dropped key leaves the last value in
  force. Clearing a test OTP takes a Restart of `supabase-auth`.
- **Secrets sit in plain text in two Docker volumes.** SMTP passwords, OAuth client secrets and
  hook secrets are in `auth-config.json` (mode 0600) and in `99_studio.env` (mode 0644). A `GET`
  of the auth config also returns `SMTP_PASS` in clear text to any Studio user; the UI never
  renders it, but it is in the JSON.
- **The email-template content URL is unauthenticated by design.** GoTrue fetches it from inside
  the compose network with no credentials, so the handler runs without authentication. It serves
  only HTML that a dashboard admin authored. A template that was never customised is not served
  at all: the env file carries `GOTRUE_MAILER_TEMPLATES_<ID>=""` and GoTrue uses its built-in
  template without making a request. The endpoint's 404 is the fallback for the window in which
  GoTrue still holds the old URL — between a reset and the reload, or until a cached template
  ages out. Do not expose that path through Kong or any public proxy.
- **One server.** Since the 2026-12 sync Studio has no Next.js build: every fork route — the five
  here and the ones stage 2 adds — is a TanStack Start file route under `apps/studio/routes/api/`,
  wrapped by `createApiHandlers` (`lib/api/apiWrapper.ts`), which also runs it in the project's
  context (`withProjectContext`).
- **Two concurrent saves can lose one.** Each file is written atomically, but the
  read-modify-write of `auth-config.json` is not locked. Fine for one admin, not for several
  saving at once.

## Stage 2: Realtime, Storage, S3, Data API, Connection pooling

Five more settings pages, un-hidden the same way and backed by four new modules under
`apps/studio/lib/api/self-hosted/service-config/`. None of it is a second copy of something stage 1
built: the JSON state file, the env-file renderer and the error classes are the ones from
`auth-config/`, widened where they had to be.

The four services apply a save differently, and that is the thing to know before using these pages.

| Page                                                             | How a save is applied                                                                                                                                                                                            | Live at run time?                                                 | What the operator does                                                                            |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Data API** — `/project/default/integrations/data_api/overview` | `ALTER ROLE authenticator IN DATABASE "<POSTGRES_DB>" SET pgrst.<setting>`, then `NOTIFY pgrst, 'reload config'` and `NOTIFY pgrst, 'reload schema'`                                                             | Yes, at once                                                      | Nothing                                                                                           |
| **Connection pooling** — Database → Settings                     | `PUT /api/tenants/<POOLER_TENANT_ID>` on Supavisor's admin API                                                                                                                                                   | Yes, at once — and every pooled client session is dropped with it | Nothing                                                                                           |
| **Realtime** — Realtime → Settings                               | `PUT /api/tenants/<REALTIME_TENANT_ID>` on Realtime's admin API. Studio also keeps the saved values in `realtime-config.json` and re-applies them on the next read whenever the live tenant has drifted off them | Yes, at once                                                      | Nothing. A Realtime restart re-seeds the tenant and loses them; the next page load puts them back |
| **Storage settings** — Storage → Files → Settings                | `storage.env`, rendered into `STORAGE_CONFIG_DIR`                                                                                                                                                                | **No**                                                            | **Restart `supabase-storage`**                                                                    |
| **S3 access keys** — Storage → S3                                | the same `storage.env`                                                                                                                                                                                           | **No**                                                            | **Restart `supabase-storage`**                                                                    |

**New backend** — `apps/studio/lib/api/self-hosted/service-config/`:

| Module         | Owns                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `postgrest.ts` | The Data API settings as `pgrst.*` role settings in the database, plus `getExposedSchemas()` for everything else that needs that list        |
| `supavisor.ts` | The pooling settings, read and written through Supavisor's admin API. Studio keeps no copy of them                                           |
| `realtime.ts`  | The Realtime settings: live values read from `_realtime.tenants`, writes through the admin API, the desired values in `realtime-config.json` |
| `storage.ts`   | The Storage settings and the one S3 key pair: `storage-config.json`, rendered to `storage.env`                                               |
| `jwt.ts`       | `signHs256Jwt` — the bearer token Supavisor and Realtime each verify against their own `API_JWT_SECRET`                                      |
| `http.ts`      | `adminFetch` — one request to a service's admin API, 10 s timeout, every failure one error class                                             |
| `errors.ts`    | `ServiceConfigValidationError` (a 400), `ServiceUnavailableError` (a 502), `ServiceConfigNotFoundError` (a 404)                              |

Each module has a `*.test.ts` beside it. `auth-config/state.ts` grew `readJsonState(fileName, dir?)`
and `writeJsonState(fileName, state, dir?)` — `readState`/`writeState` are now wrappers over them —
and `auth-config/render.ts`'s `writeEnvFile` grew an optional file name, so `storage.env` and
`99_studio.env` go through one renderer.

**New API routes** under `apps/studio/routes/api/platform/`, each with a test at the matching path
under `apps/studio/tests/routes/api/platform/`:

| Route                               | Methods                                                             |
| ----------------------------------- | ------------------------------------------------------------------- |
| `projects/$ref/config/postgrest.ts` | `GET`, and a `PATCH` that is new — the route itself already existed |
| `projects/$ref/config/pgbouncer.ts` | `GET`, `PATCH`                                                      |
| `projects/$ref/config/supavisor.ts` | `GET` — this is the one the Connect sheet reads                     |
| `projects/$ref/config/realtime.ts`  | `GET`, `PATCH`                                                      |
| `projects/$ref/config/storage.ts`   | `GET`, `PATCH`                                                      |
| `storage/$ref/credentials/index.ts` | `GET`, `POST`                                                       |
| `storage/$ref/credentials/$id.ts`   | `DELETE`                                                            |

`pages/api/platform/database/[ref]/pooling.ts` and its TanStack mirror are deleted. Nothing
referenced either, and the pooling pages read the two routes above instead.

**The gate edits** — sixteen upstream files, most with a comment on the spot saying why:

| Page               | Files                                                                                                                                                                                                                                                                                                                                       | Change                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Data API           | `components/interfaces/Settings/API/PostgrestConfig.tsx`, `routes/project/$ref/settings/api.tsx`                                                                                                                                                                                                                                            | The save is gated on the permission alone rather than on `IS_PLATFORM`, and both environments now redirect to the Data API integration page                                                            |
| Connection pooling | `data/database/pgbouncer-config-query.ts`, `data/database/supavisor-configuration-query.ts`, `routes/project/$ref/database/settings.tsx`, `components/interfaces/Settings/Database/ConnectionPooling/ConnectionPooling.tsx`                                                                                                                 | Both queries run self-hosted, the database settings page renders the pooling card, and both field descriptions stop quoting defaults belonging to a compute size the self-hosted project does not have |
| Realtime           | `data/realtime/realtime-config-query.ts`, `components/layouts/RealtimeLayout/RealtimeMenu.utils.ts`, `routes/project/$ref/realtime/settings.tsx`                                                                                                                                                                                            | The query runs self-hosted, the Settings entry is always in the menu, and the settings page drops upstream's "not available for self-hosted" notice                                                    |
| Storage and S3     | `data/config/project-storage-config-query.ts`, `data/storage/s3-access-key-query.ts`, `components/layouts/StorageLayout/StorageBucketsLayout.tsx`, `components/interfaces/Storage/StorageMenuV2.tsx`, `components/interfaces/Storage/StorageSettings/StorageSettings.tsx`, `components/interfaces/Storage/StorageSettings/S3Connection.tsx` | Both queries run self-hosted, the Settings tab and the S3 group are unconditional, and both pages carry an admonition saying a restart is what applies a save                                          |
| All five           | `routes/api/platform/organizations/index.ts`                                                                                                                                                                                                                                                                                                | The organisation stub reports `usage_billing_enabled: true`. Nobody is billed self-hosted, and a missing flag reads as "spend cap on" and disables every usage-based input                             |

**Also modified:** `apps/studio/turbo.jsonc` (eleven new names),
`apps/studio/routeTree.gen.ts` (six routes added, one removed),
`apps/studio/.github/eslint-rule-baselines.json`, and three callers that now take the exposed-schema
list from the database rather than from `PGRST_DB_SCHEMAS` — `lib/api/self-hosted/mcp.ts` (the
security and performance advisors), `lib/api/self-hosted/generate-types.ts`, and
`routes/api/platform/projects/$ref/run-lints.ts`.

### How it works

Four services, four different answers to "where does the setting live".

1. **Data API — the database is the record.** PostgREST reads `pgrst.*` settings off the
   `authenticator` role and picks up a change on a `NOTIFY`, so there is nothing for Studio to
   remember. A `GET` reads `pg_db_role_setting`, preferring the row scoped to this database over a
   global one, and falls back field by field to `PGRST_DB_SCHEMAS`, `PGRST_DB_MAX_ROWS` and
   `PGRST_DB_EXTRA_SEARCH_PATH`. A `PATCH` writes only the fields the body names, then sends both
   reload notifications.
2. **Connection pooling — Supavisor is the record.** A `GET` reads the tenant named by
   `POOLER_TENANT_ID`. A `PATCH` reads it, replaces `default_pool_size` and `default_max_clients`,
   and `PUT`s the whole tenant back, because Supavisor's changeset validates the whole thing and
   would reject a body carrying only the changed field. Studio keeps no copy.
3. **Realtime — the tenant is the record, with a memory beside it.** Live values are read from
   `_realtime.tenants` over pg-meta; writes go through the admin API, because an `UPDATE` on the
   table would leave every running Realtime node serving its cached copy. The values the operator
   asked for also go into `realtime-config.json`, and a read that finds the tenant has drifted from
   them re-applies them before answering. That is what survives a Realtime restart, whose seed
   deletes the tenant and inserts a fresh one.
4. **Storage — nothing can be told anything.** `storage-api` reads its upload limit, its
   image-transformation flag, its S3-protocol flag and its S3 key pair once, at process start, and
   has no admin API and no config table behind them. So a save records the settings in
   `storage-config.json`, renders `storage.env`, and the operator restarts the container, whose
   `command` sources that file before it execs the server. Both pages say so, above the form.

Reads that need the database go through pg-meta on the read-write connection
(`POSTGRES_USER_READ_WRITE`), because `_realtime` is Realtime's own schema and the read-only role is
not granted on it. Nothing on those paths writes.

Both JSON files sit in `STUDIO_AUTH_STATE_DIR` — the `studio-auth-state` volume stage 1 already
mounts — at mode 0600. `storage.env` goes to `STORAGE_CONFIG_DIR` at mode 0644. Every one of them is
written to a temporary name and renamed, so a reader never sees a half-written file.

### Environment variables Studio reads

All eleven are new to `turbo.jsonc`; none is required, and every default below is the one in the
code.

| Variable                                                     | Default                                         | Used for                                                                                          |
| ------------------------------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `SUPAVISOR_URL`                                              | `http://supabase-supavisor:4000`                | Supavisor's admin API                                                                             |
| `POOLER_TENANT_ID`                                           | `dev_tenant`                                    | The tenant the pooling page reads and writes                                                      |
| `POOLER_PROXY_PORT_TRANSACTION`                              | `6543`                                          | The port every pooler connection string names                                                     |
| `REALTIME_URL`                                               | `http://realtime-dev:4000`                      | Realtime's admin API                                                                              |
| `REALTIME_TENANT_ID`                                         | `realtime-dev`                                  | The tenant the Realtime page reads and writes                                                     |
| `STORAGE_CONFIG_DIR`                                         | `/etc/studio-config`                            | Where `storage.env` is written                                                                    |
| `UPLOAD_FILE_SIZE_LIMIT`                                     | `52428800`                                      | What the Storage settings page shows before anything has been saved                               |
| `ENABLE_IMAGE_TRANSFORMATION`                                | off — only the exact string `true` turns it on  | Same                                                                                              |
| `S3_PROTOCOL_ENABLED`                                        | on — only the exact string `false` turns it off | Same                                                                                              |
| `S3_PROTOCOL_ACCESS_KEY_ID`, `S3_PROTOCOL_ACCESS_KEY_SECRET` | —                                               | The key pair the S3 page lists before anything has been saved. Both must be set, or it lists none |

Names that stage 1 or the stock compose already sets are read here too. `AUTH_JWT_SECRET` (signs the
bearer token for both admin APIs, and must equal the stack's `JWT_SECRET`, which is what Supavisor
and Realtime hold as `API_JWT_SECRET`), `SUPABASE_PUBLIC_URL` (default `http://localhost:8000` — the
host in every pooler connection string), `POSTGRES_DB` (default `postgres` — the database a Data API
write is scoped to), and `PGRST_DB_SCHEMAS` / `PGRST_DB_MAX_ROWS` / `PGRST_DB_EXTRA_SEARCH_PATH`
(defaults `public,graphql_public`, `1000` and `public` — the Data API fallbacks for a setting the
database does not carry).

### Coolify compose changes

On top of stage 1's block. One new bind mount, shared by two services, and the mirrored settings.

<!-- prettier-ignore -->
```yaml
services:
  supabase-studio:
    volumes:                  # add
      - './volumes/studio-config:/etc/studio-config'
    environment:              # add
      - STORAGE_CONFIG_DIR=/etc/studio-config
      - 'SUPAVISOR_URL=http://supabase-supavisor:4000'
      - 'POOLER_TENANT_ID=${POOLER_TENANT_ID:-dev_tenant}'
      - 'POOLER_PROXY_PORT_TRANSACTION=${POOLER_PROXY_PORT_TRANSACTION:-6543}'
      - 'REALTIME_URL=http://realtime-dev:4000'
      - REALTIME_TENANT_ID=realtime-dev
      - UPLOAD_FILE_SIZE_LIMIT=524288000
      - ENABLE_IMAGE_TRANSFORMATION=true
      - S3_PROTOCOL_ENABLED=true

  supabase-storage:
    volumes:                  # add
      - './volumes/studio-config:/etc/studio-config:ro'
    command:                  # add (image has no ENTRYPOINT; CMD is node dist/start/server.js)
      - sh
      - '-c'
      - 'set -a; [ -f /etc/studio-config/storage.env ] && . /etc/studio-config/storage.env; set +a; exec node dist/start/server.js'
```

As in stage 1, this is list-style (`- KEY=value`) because that is the form the Coolify Supabase
template uses. Convert to `KEY: value` if the compose you are editing writes `environment:` as a
mapping, and never mix the two under one service.

Seven things about that block:

- **The sourced file is what overrides the compose `environment:`.** The container's environment is
  in place before the `command` runs, and `set -a` plus `.` writes over it. That is the whole
  mechanism: it is how a dashboard save reaches a service that reads its configuration once at
  start.
- **`set -a` is not optional.** `renderEnvFile` emits bare `KEY="value"` lines with no `export`,
  which a POSIX shell makes shell-local rather than environment. Without `set -a` the storage server
  starts on the compose values and every save is silently a no-op — the worst failure this page has,
  because nothing reports it. The `[ -f … ]` guard is what lets the container start before Studio
  has ever written the file, and `exec` is what keeps the server as PID 1 so signals still reach it.
- **Check the image's entrypoint before pasting the `command`.** The comment reflects
  `supabase/storage-api` as it ships today;
  `docker inspect --format '{{json .Config}}' supabase/storage-api:<tag>` says what your tag
  actually has. If the image gains an `ENTRYPOINT`, this block belongs under `entrypoint:` instead,
  or the shell line becomes an argument to it.
- **The mirrored values must match what `supabase-storage` is really running.**
  `UPLOAD_FILE_SIZE_LIMIT`, `ENABLE_IMAGE_TRANSFORMATION` and `S3_PROTOCOL_ENABLED` on the _Studio_
  container are not read by storage-api — they are what Studio answers the first `GET` with, before
  anything has been saved, so that the page opens on the truth. The `524288000` above is 500 MB;
  upstream's compose ships a 50 MB limit and spells it `FILE_SIZE_LIMIT` on the storage service
  (`docker/docker-compose.yml:372`). It is the number that has to agree, not the name — a save
  renders all three spellings of the limit into `storage.env` (`FILE_SIZE_LIMIT`,
  `UPLOAD_FILE_SIZE_LIMIT` and `UPLOAD_FILE_SIZE_LIMIT_STANDARD`), so it lands whichever one the
  storage service reads.
- **`./volumes/studio-config` is created by Docker on the first start**, because that is what a
  short-syntax bind mount does when the host path is missing. It is created root-owned; Studio's
  container runs as root and writes `storage.env` into it at mode 0644. Storage only reads it, which
  is what the `:ro` on its mount says.
- **The two service URLs have to name the services as your compose file spells them.** The defaults
  above are the Coolify template's names. A stack built from upstream's `docker/docker-compose.yml`
  calls them `supavisor` (container `supabase-pooler`) and `realtime` (container
  `realtime-dev.supabase-realtime`), and would need `SUPAVISOR_URL=http://supavisor:4000` and
  `REALTIME_URL=http://realtime:4000`. One command below tells you which you have.
- **Stage 1's `studio-auth-state` volume is required here too.** `realtime-config.json` and
  `storage-config.json` live in it, beside `auth-config.json`. Stage 2 adds no state volume of its
  own.

### Verifying a deployment

**Data API.** Set "Max rows" to 3 and save, then ask PostgREST for a table with more rows than that:

```bash
curl -s "<public url>/rest/v1/<table>?select=*" -H "apikey: <anon key>" | jq length
```

Expected: `3`. The reload is a `NOTIFY` sent in the same statement, so it is live by the time the
save returns.

**Connection pooling and Realtime.** Both admin APIs want a bearer token signed with the secret
Studio holds as `AUTH_JWT_SECRET`. This mints the same token Studio does — it is
`lib/api/self-hosted/service-config/jwt.ts` written out longhand — and reads the tenant back:

```bash
docker exec <studio-container> node -e '
const { createHmac } = require("node:crypto")
const b64 = (value) => Buffer.from(value, "utf8").toString("base64url")
const now = Math.floor(Date.now() / 1000)
const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))
const claims = b64(JSON.stringify({ iat: now, exp: now + 300 }))
const sig = createHmac("sha256", process.env.AUTH_JWT_SECRET)
  .update(head + "." + claims)
  .digest("base64url")
const [base, tenant] =
  process.argv[1] === "realtime"
    ? [process.env.REALTIME_URL || "http://realtime-dev:4000",
       process.env.REALTIME_TENANT_ID || "realtime-dev"]
    : [process.env.SUPAVISOR_URL || "http://supabase-supavisor:4000",
       process.env.POOLER_TENANT_ID || "dev_tenant"]
fetch(base + "/api/tenants/" + tenant, {
  headers: { Authorization: "Bearer " + head + "." + claims + "." + sig },
})
  .then((r) => r.json())
  .then((body) => console.log(JSON.stringify(body.data, null, 2)))
' supavisor
```

Change the pool size on Database → Settings, run it, and `default_pool_size` on the tenant is the
new number. Run it again with `realtime` in place of `supavisor` after changing a rate limit on
Realtime → Settings.

A 401 or 403 means the Studio container's `AUTH_JWT_SECRET` is not the stack's `JWT_SECRET`. A
refused connection means the URL names a host the compose network does not have — see the note above
about service names. Realtime's admin API serialises only five of its nine settings columns;
`max_bytes_per_second`, `max_presence_events_per_second`, `max_payload_size_in_kb` and `suspend` are
not among them, and Studio reads those straight from `_realtime.tenants`, so for those four the page
itself is the check.

**Storage.** A save writes the file. The restart is what applies it.

```bash
docker exec <storage-container> cat /etc/studio-config/storage.env
docker exec <storage-container> sh -c "tr '\0' '\n' < /proc/1/environ | grep UPLOAD_FILE_SIZE_LIMIT"
```

Both lines run against the storage container, and the second one reads `/proc/1/environ` rather than
running `env`. That is the whole point of the check: `docker exec … env` prints the environment
Docker hands a _new_ process, which is the compose `environment:` and nothing else. The sourced file
is read by the shell in `command:`, so it only ever exists in the environment of the server it
`exec`s — PID 1. An `env` that agrees with the file proves only that the compose values happened to
match.

So the first line is the saved file as storage sees it, and the second is what the running server was
actually started with. Before the restart they disagree; after a Restart of `supabase-storage` in
Coolify they agree, and that is the pass. Two ways to fail it:

- **The first line errors, or shows a file older than the last save.** The bind mount did not reach
  storage: the `volumes:` entry is missing from `supabase-storage`, or it names a different host path
  than the one on `supabase-studio`. Saves are landing where the container cannot see them.
- **The second line prints the compose value while the file holds the saved one** — or prints
  nothing, on a stack whose storage service only sets `FILE_SIZE_LIMIT`. The `command:` lost its
  `set -a`, the assignments stayed shell-local, and the server started on the compose environment.
  This is the worst failure these two pages have: the page goes on reporting the saved value and
  nothing anywhere says the service never received it.

The same check with `S3_PROTOCOL_ACCESS_KEY_ID` covers the S3 page; an S3 client signing with the key
the page shows can list buckets once the restart is through.

### Known limitations

- **Realtime's `connection_pool`, `postgres_changes_pool` and `presence_enabled` are stored but
  never applied.** They are in the platform's config contract and round-trip through the UI, but
  none of the three is a column on Realtime's tenant, so nothing is ever sent. `presence_enabled`
  the form does not send at all; only a direct API call can set it.
- **One S3 access key, ever.** Self-hosted storage-api authenticates the S3 protocol against a
  single `S3_PROTOCOL_ACCESS_KEY_ID`/`_SECRET` pair from its environment — there is no table of keys
  — so the create endpoint refuses a second key while one is live rather than silently replacing the
  first. Revoking stores a tombstone rather than dropping the record, because Studio's own container
  still carries the compose `S3_PROTOCOL_ACCESS_KEY_ID` and without it the next read would present a
  key storage no longer accepts.
- **The S3 secret sits in plain text in two places.** `storage-config.json` at mode 0600 in the
  `studio-auth-state` volume, and `storage.env` at mode 0644 on the host bind mount. The same stance
  as stage 1's `99_studio.env`, which already carries SMTP passwords and OAuth client secrets.
- **The region on the S3 page is `local`, and it is not storage-api's setting.** It comes from
  Studio's self-hosted project stub (`lib/constants/api.ts:22`). storage-api signs against its own
  `STORAGE_S3_REGION` — `us-east-1` unless the compose file says otherwise — and does not enforce a
  region match, so any region signs and the one the page shows works. Use it, and do not read it as
  a report of what the storage service is configured with. That variable is storage-api's and
  nothing in this repository reads it, so check it against your compose file if an S3 client ever
  rejects a signature.
- **The Data API settings override the `PGRST_*` compose variables from the first save on.** An
  in-database `pgrst.*` role setting beats the container environment, so changing `PGRST_DB_SCHEMAS`
  or `PGRST_DB_MAX_ROWS` in Coolify after a save from the dashboard will look like it did nothing.
  The same shape as stage 1's "the UI wins over Coolify", for the same kind of reason.
- **`db_pool` and `db_pool_acquisition_timeout` are read-only self-hosted.** PostgREST's `db-pool`
  is neither reloadable nor an in-database setting, so there is nothing a save could write that
  PostgREST would read. The field is disabled with the placeholder `Set by PGRST_DB_POOL`, a body
  carrying either key is accepted and moves neither, and a `GET` answers `null`. The citation is at
  the top of `service-config/postgrest.ts`.
- **The pooler port is not published on this stack.** Nothing in the Coolify compose file gives
  `supabase-supavisor` a `ports:` entry, so 6543 listens only inside the compose network. The
  connection strings the pooling page and the Connect sheet print
  (`…@<public host>:6543/postgres`) name the right tenant and the right port and still do not
  connect from outside: another container on that network reaches them, your laptop does not. Read
  them as informational unless you publish the port yourself:

  <!-- prettier-ignore -->
  ```yaml
    supabase-supavisor:
      ports:                    # optional — exposes the transaction pooler publicly
        - '${POOLER_PROXY_PORT_TRANSACTION:-6543}:6543'
  ```

  Publishing it puts Postgres authentication on the public internet, so pair it with a firewall rule
  that limits 6543 to the addresses that need it.

- **A pooling save drops every pooled client session.** Supavisor purges its caches and terminates
  the tenant's pools on a successful write, which is also why the new pool size applies without a
  restart. Applications reconnect; a transaction in flight does not.
- **A pooling save also rewrites Supavisor's user rows.** The admin API does not return a user's id
  and the tenant's `users` association replaces on write, so each save deletes the old rows and
  inserts equivalent ones with fresh ids and timestamps. Same user, same password, same mode.
- **A tenant with `upstream_ssl` and `upstream_verify: "peer"` cannot be saved.** Supavisor never
  serialises `upstream_tls_ca` back, so the full changeset a `PUT` needs cannot be reassembled, and
  the save returns a 502 carrying Supavisor's own refusal. The default self-hosted stack has
  `upstream_ssl: false` and never meets this.
- **Some pooling fields are echoed, not stored.** `pool_mode`, `ignore_startup_parameters`,
  `pgbouncer_enabled`, `query_wait_timeout`, `reserve_pool_size`, `server_idle_timeout` and
  `server_lifetime` are in the platform's contract and have no Supavisor counterpart. A save
  carrying them is accepted and they go nowhere. Only `default_pool_size` and `max_client_conn`
  move.
- **A Realtime restart loses the settings until the next page load.** The container's seed deletes
  the tenant and inserts a fresh one carrying only a name, a JWT secret and the CDC extension. The
  next read of Realtime → Settings notices the drift and re-applies what Studio saved — but between
  the restart and that page load, Realtime runs on its seeded defaults.
- **A Realtime re-apply that fails is only in the log.** If the write cannot land, the page still
  answers, with the values the operator asked for, and the Studio container's log carries a
  `[realtime-config]` warning. Nothing in the UI says the numbers on screen are not the ones
  running.
- **A Data API `GET` now depends on the database.** The old handler answered from the container
  environment and could not fail. Reading the role settings means that page shows an error while
  pg-meta or Postgres is down, rather than showing values that may be wrong.
- **`POSTGRES_DB` has to be a plain identifier.** A Data API write scopes the role setting with
  `IN DATABASE "<name>"`, and the name is checked against `/^[A-Za-z_][A-Za-z0-9_]*$/` and 63
  characters before it is quoted in, because it is interpolated rather than bound. A hyphenated
  database name is refused with a message naming the variable. Supabase ships `postgres`.
- **The key from the container environment reports as created today.** The compose
  `S3_PROTOCOL_ACCESS_KEY_ID` carries no creation time, so the S3 table renders "Today" for a key
  that may be months old. The description column reads `From container environment`, which is the
  honest signal.
- **Two concurrent saves can lose one.** `realtime-config.json` and `storage-config.json` are each
  written atomically, but the read-modify-write around them is not locked — the same limitation
  stage 1 records for `auth-config.json`, and now also reachable by a Storage settings save racing
  an S3 key revoke.
- **The five pages are un-hidden under the Supabase CLI as well, where none of them work.** Point
  `supabase start` at this image and the pages appear, but that stack spells its services
  differently and mounts no config directory, so the admin URLs name hosts it does not have and
  pooling and Realtime answer 502 while a Storage save writes a file nothing reads. The fork is
  built for the Coolify compose stack described above.

## Explorer & Notebooks

Upstream ships Explorer — a workspace that runs SQL, saves it into notebooks and chats with the
Assistant — as an opt-in preview behind the `explorer` flag, and marks it platform-only. Self-hosted
the flag can never be on, and the content API kept nothing but SQL snippets, so every notebook
request failed. The fork offers the preview self-hosted, still **off until someone turns it on**:
account menu → Feature previews → Explorer & Notebooks → Enable feature. Once on, Explorer replaces
the SQL Editor item in the sidebar, as it does on the platform; the SQL Editor and its snippets stay
at `/project/<ref>/sql`, which Explorer links to. Turning the preview off again brings the menu back.

**The gate edits** — each with a comment on the spot:

| File                                                                             | Change                                                                                               |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `apps/studio/components/interfaces/App/FeaturePreview/useFeaturePreviews.ts`     | The Explorer preview is enabled and not platform-only off the platform. Still not opt-in by default. |
| `apps/studio/components/interfaces/App/FeaturePreview/FeaturePreviewContext.tsx` | `useIsExplorerEnabled` lets the preview toggle alone decide off the platform.                        |
| `apps/studio/components/interfaces/ProjectHome/Home.utils.ts`                    | The home page's reports slot shows self-hosted once Explorer is on, holding Notebooks.               |
| `apps/studio/components/interfaces/Explorer/ExplorerPreviewSuggestion.tsx`       | A notebook page opened by link while the preview is off suggests turning it on, as on the platform.  |

**Where notebooks are kept.** `apps/studio/lib/api/self-hosted/notebooks.ts` stores each notebook as
its whole content row in one file, `<SNIPPETS_MANAGEMENT_FOLDER>/.notebooks/<id>.json`, written
atomically at mode 0600. That is inside the snippets volume the stock compose already mounts
(`./volumes/snippets:/app/snippets`), so notebooks survive a redeploy with nothing added. The snippet
listing skips dot-entries, so `.notebooks` never shows up in the SQL Editor as a folder. The content
routes under `apps/studio/routes/api/platform/projects/$ref/content/` (upstream's files, with
`Fork:` branches) route by type: `type=notebook`
lists, counts, saves and reads notebooks, and every other request is the SQL Editor's as before.
A notebook cell saved without an `_id` gets one, because the client requires it on every read.

**Not covered:**

- **The Assistant does not see notebooks.** Its notebook tools stay platform-only
  (`apps/studio/lib/ai/is-explorer-enabled.ts`); self-hosted it gets the tools the registry in
  `apps/studio/lib/ai/tools/index.ts` marks for self-hosted, and needs `OPENAI_API_KEY` for anything
  at all.
- **Log cells** are written for the platform's log store and are expected to fail against
  self-hosted analytics. Database cells run through pg-meta like the SQL Editor.
- **Two saves of one notebook at once:** the last write wins.

## Issues

Upstream's Issues — the inbox that replaces Advisors, and since the 2026-12 sync the project home's
card in place of the Advisor card — sits behind the ConfigCat flag `issuesInbox`. Self-hosted Studio
loads no flags, so `useFlag` answers `false` for every name and the home card would simply vanish.
The fork answers that flag `true` self-hosted, in one place rather than at its two dozen call sites:

| File                                             | Change                                                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `apps/studio/lib/constants/self-hosted-flags.ts` | `SELF_HOSTED_FLAGS`: the flags a self-hosted Studio treats as on (`issuesInbox`).                               |
| `apps/studio/routes/__root.tsx`                  | Passes `SELF_HOSTED_FLAGS` to `FeatureFlagProvider` as `fallbackFlags` when not on the platform.                |
| `packages/common/feature-flags.tsx`              | `fallbackFlags` on the provider and its context; `useFlag` answers from it while no ConfigCat flags are loaded. |

Issues are built from the advisor lints, which the fork's `run-lints` route serves. The health checks
(`healthAdvisor` flag) and the banned-IP signals stay platform-only and are simply absent.

## Storage object versioning

Upstream ships object versioning (archived files, version history, restore, lifecycle rules) as a
preview behind the ConfigCat flag `storageVersioningPrivateAlpha`, on by default where the flag is
on. storage-api serves all of it single-tenant from v1.80 with `STORAGE_VERSIONING_ENABLED` and
`STORAGE_LIFECYCLE_ENABLED`, which both composes set next to `supabase/storage-api:v1.84.14`. The
fork answers the flag `true` self-hosted (`SELF_HOSTED_FLAGS`, as for Issues) and keeps the preview
**off until someone turns it on**: account menu → Feature previews → Storage object versioning.
Versioning then still has to be turned on per bucket (bucket settings); existing buckets keep it off.

**Lifecycle rules are stored, not applied.** storage-api saves them, and nothing in it ever expires
a noncurrent version. Self-hosted, the bucket settings, the lifecycle rules list and the preview say
so (`apps/studio/components/interfaces/Storage/LifecycleSelfHostedNotice.tsx`); old versions are
deleted from a file's version history.

Studio reports `capabilities.object_versioning` from `STORAGE_VERSIONING_ENABLED` in the project's
environment (`apps/studio/lib/api/self-hosted/service-config/storage.ts`), and the versioning pages
show only where it is `true`: the single-stack compose mirrors it into Studio, and the platform's
`STACK_SETTINGS` (`apps/studio/lib/api/self-hosted/control-plane-registry.ts`) carries it, kept equal
to `project-compose.yaml` by its test. So a platform Studio with this change offers versioning for
every project; run `POST /projects/<ref>/stack` on each project first.

**The gate edits** — each with a comment on the spot:

| File                                                                                                       | Change                                                                       |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `apps/studio/lib/constants/self-hosted-flags.ts`                                                           | `storageVersioningPrivateAlpha: true` offers the preview self-hosted         |
| `apps/studio/components/interfaces/App/FeaturePreview/useFeaturePreviews.ts`                               | The preview is not opt-in by default off the platform                        |
| `apps/studio/data/storage/bucket-lifecycle-query.ts`                                                       | Runs self-hosted                                                             |
| `apps/studio/data/storage/versioning/archived-objects-query.ts`                                            | Runs self-hosted                                                             |
| `apps/studio/data/storage/versioning/archived-object-names-query.ts`                                       | Runs self-hosted                                                             |
| `apps/studio/data/storage/versioning/object-versions-query.ts`                                             | Runs self-hosted                                                             |
| `apps/studio/components/interfaces/Storage/FilesBuckets/BucketVersioningFields/LifecyclePolicySection.tsx` | Shows the notice; the "no policy" warning does not promise automatic deletes |
| `apps/studio/components/interfaces/Storage/StoragePolicies/BucketLifecycleRules/BucketLifecycleRules.tsx`  | Shows the notice                                                             |
| `apps/studio/components/interfaces/App/FeaturePreview/StorageVersioningPreview.tsx`                        | One self-hosted sentence about lifecycle rules                               |

**The storage routes** (upstream files under `apps/studio/routes/api/platform/storage/$ref/buckets/`,
each edit with a `Fork:` comment): `index.ts` (create) passes `versioning_status` on when it is
`ENABLED`, so a create still works against an older storage-api; `$id/index.ts` (update) passes a
status change on; `$id/objects/move.ts` passes `sourceVersionId` (restoring a version);
`$id/objects/sign.ts` and `$id/objects/public-url.ts` pass `options.versionId` and nothing else from
`options`, as before. The fork's own `$id/lifecycle.ts` (`GET`, `PUT`, `DELETE`) maps the platform's
snake_case to storage-js and passes storage-api's own status on, so a bucket without a policy
answers 404. Tests: `apps/studio/tests/routes/api/platform/storage/$ref/buckets/versioning.test.ts`.

## MCP: no feedback tools

Upstream's self-hosted MCP server (`/api/mcp`) offers a `feedback` tool group whose
`submit_feedback` and `delete_feedback` post what an agent writes to Supabase's cloud. The fork
leaves the group out: `routes/api/mcp/index.ts` does not accept `features=feedback`, and
`getSelfHostedPlatform` in `lib/api/self-hosted/mcp.ts` builds no feedback operations.

## Updating from upstream

This repository is standalone: it is no longer a GitHub fork of `supabase/supabase`, and nothing
moves between the two on its own. Two remotes matter. `origin` is this repository,
`https://github.com/Krowli/supabase-full-access.git`, whose `main` branch the publish workflow
runs from. `upstream` is `https://github.com/supabase/supabase.git`, whose default branch is
`master`.

Updates are taken **by merge, reviewed by hand**. A merge keeps this repository's history and the
shas the published images were built from; nothing here is force-pushed.

```bash
# One time, if the upstream remote does not exist yet.
git remote add upstream https://github.com/supabase/supabase.git

git fetch upstream master

# Read every conflict before resolving it — the likely spots are listed below.
# Merging a named upstream commit instead of the tip, such as the one the weekly
# supabase/studio image was built from, works the same way: git merge <that-commit>.
git merge upstream/master

npx -y pnpm@12.21.0 --filter studio test
npx -y pnpm@12.21.0 --filter studio typecheck

git push origin main
```

The conflicts land in the same few places:

- `apps/studio/routeTree.gen.ts` is generated. Take upstream's version and regenerate it rather
  than merging it by hand.
- `apps/studio/.github/eslint-rule-baselines.json` and `apps/studio/turbo.jsonc` both carry
  entries this fork added to files upstream keeps editing.
- The gate edits, since upstream owns every file they sit in: the four in stage 1 and the sixteen
  in stage 2.
- `pnpm-workspace.yaml` carries one added line, `'!apps/control-plane'`. It keeps the control
  plane (`deploy/platform/SPEC.md`), a standalone npm package, out of the workspace and out of
  `pnpm-lock.yaml`. Keep the line when upstream edits the `packages` list.

Pushing `main` runs `.github/workflows/studio-fork-publish.yml`, which publishes
`ghcr.io/krowli/supabase-full-access-studio:latest` and a dated `YYYY.MM.DD-sha-<sha>` tag. Wait
for it to go green, then change the image tag in Coolify and redeploy.

The workflow pushes as `${{ github.actor }}` with the built-in `GITHUB_TOKEN`, so the repository
has to live under the `krowli` account for that image path to be writable. Under a different
owner, change `images:` in the workflow to match, or the push fails with a 403.

The image is the TanStack Start build (Vite + Nitro, `node apps/studio/server.js` on port 3000);
upstream removed the Next.js build and its `STUDIO_FRAMEWORK` build-arg in the 2026-12 sync. The
one build-arg the workflow passes, `NEXT_PUBLIC_IS_MULTI_PROJECT`, is declared in the Dockerfile's
`build` stage: Vite inlines `NEXT_PUBLIC_*` at build time, so a merge that drops that `ARG` ships a
platform image without the project switcher and no error.

### The daily check

`.github/workflows/upstream-sync.yml` runs every day at 05:00 UTC (and on demand from the Actions
tab). It fetches `upstream/master`, and when it holds commits that `main` does not, it force-pushes
that tip to the branch `upstream-master` and opens a pull request `upstream-master` → `main`, or
refreshes the one already open. The body says whether a merge into `main` is clean or lists the
conflicting files, and carries the incoming commits and the checklist above. Nothing is merged by
the workflow; a person or an agent resolves conflicts on the pull request, runs the studio tests and
typecheck, and merges. When `main` already contains upstream, the run ends without opening anything.

The workflow needs one secret, `UPSTREAM_SYNC_TOKEN`: a fine-grained personal access token for this
repository with **Contents**, **Pull requests** and **Workflows** set to read and write. The built-in
`GITHUB_TOKEN` cannot push commits that touch `.github/workflows`, and upstream's do, so without the
secret the run stops at its first step with a message saying what is missing.
