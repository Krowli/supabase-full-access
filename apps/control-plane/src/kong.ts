// The shared Kong runs DB-less. The control plane owns its whole declarative config: it renders
// it from the registry and applies it with the admin API's `POST /config`, which validates the
// entire config and swaps it atomically, or answers 400 and keeps serving the previous one.
// Routes follow docker/volumes/api/kong.yml, scoped per project by `hosts: [<ref>.<suffix>]`, plus the
// project's own public host when it has one (PROJECT_PUBLIC_HOSTS): both names reach it.

/** A project as Kong routes it. Upstreams are the project containers on the `coolify` network. */
export type GatewayProject = {
  ref: string
  uuid: string
  anonKey: string
  serviceKey: string
  /** Edge Functions deployed: /functions/v1/ routes to the project's edge-runtime. */
  functions?: boolean
}

export type KongRenderOptions = {
  domainSuffix: string
  /** Projects with a public host of their own, by ref (src/template.ts parsePublicHosts). */
  publicHosts?: Readonly<Record<string, string>>
  /** The shared Realtime as Kong reaches it, e.g. http://realtime:4000. */
  realtimeUrl: string
  /** Studio behind basic auth at `studio.<suffix>`, like the fork kong.yml's `dashboard` route. */
  dashboard?: DashboardOptions
}

export type DashboardOptions = {
  /** Studio as Kong reaches it, e.g. http://studio:3000. */
  url: string
  username: string
  password: string
}

/** The dashboard's public host label. Project refs are 20 letters, so it cannot be a ref. */
export const DASHBOARD_LABEL = 'studio'

export const dashboardHost = (domainSuffix: string) => `${DASHBOARD_LABEL}.${domainSuffix}`

type Plugin = { name: string; config?: Record<string, unknown> }
type KongService = {
  name: string
  url: string
  connect_timeout?: number
  read_timeout?: number
  write_timeout?: number
  routes: Record<string, unknown>[]
  plugins: Plugin[]
}
export type KongConfig = {
  _format_version: '3.0'
  consumers: Record<string, unknown>[]
  services: KongService[]
}

// The fork's legacy-key expression (kong-entrypoint.sh): pass the caller's Authorization through,
// else use the apikey. Kong evaluates $(...) per request.
const AUTH_EXPR =
  "$((headers.authorization ~= nil and headers.authorization:sub(1, 10) ~= 'Bearer sb_' and headers.authorization) or headers.apikey)"

/**
 * A token GoTrue's OAuth server issued to a third-party client (an AI assistant signed in through
 * a project's OAuth 2.1 server) carries a top-level `client_id`, and `role: oauth_client` once the
 * project's access-token hook (podatekgieldy migration 132) is on. GoTrue itself does not limit
 * what such a token does on its own user endpoints: with it a client could change the person's
 * password or e-mail, enrol a second factor, or sign every session out. This rule lets such a
 * token reach only what an assistant needs, `GET /auth/v1/user` (the MCP checks the token there)
 * and `/auth/v1/oauth/userinfo`, and answers every other keyed route 403. Every other token,
 * missing or not a JWT, passes unchanged: GoTrue, PostgREST and Storage still decide on it.
 *
 * The payload is read without checking the signature. That is safe for a refusal: a client that
 * edits the claims away breaks the signature, and the upstream refuses the token.
 * Every word of the Authorization header that is a whole JWT is read, whatever the scheme says:
 * GoTrue accepts `(?i)^bearer `, so `BEARER <token>` must not slip past a `Bearer` pattern. It is
 * the only header GoTrue, PostgREST and Storage take a user's token from; on storage-v1, with no
 * key-auth, request-transformer has already copied a lone `apikey` into it. A request with two
 * Authorization headers, one over 16 KB, or more headers than the 1000 read (which could hide the
 * Authorization header from the rule), gets 400 (`authorization_header_refused`) on these routes. The header is split into words first and each word matched anchored: an unanchored
 * search took about 300 ms per request on 8 KB of letters (measured on kong/kong:3.9.1), and
 * storage-v1 and functions-v1 need no key.
 * A third-party auth token (Cognito-style) with a top-level `client_id` would be refused too; no
 * project on this platform accepts one (PGRST_JWT_SECRET is the project's own secret).
 * Only the top-level `client_id` and `role` count, decoded with cjson.safe, so nothing in
 * `user_metadata` triggers the rule. cjson.safe must be in KONG_UNTRUSTED_LUA_SANDBOX_REQUIRES;
 * without it the rule fails closed: it logs and refuses any JWT whose payload text mentions
 * `client_id` or `oauth_client` (a site session with such a word in its metadata included).
 */
const OAUTH_CLIENT_SCOPE_LUA = (allowed: string) => `local headers, truncated = kong.request.get_headers(1000)
if truncated then
  return kong.response.exit(400, { code = "authorization_header_refused", message = "Too many request headers." })
end
local auth = headers["authorization"]
if type(auth) == "table" then
  return kong.response.exit(400, { code = "authorization_header_refused", message = "Send one Authorization header." })
end
if auth then
  if #auth > 16384 then
    return kong.response.exit(400, { code = "authorization_header_refused", message = "The Authorization header is over 16 KB." })
  end
  local ok, cjson = pcall(require, "cjson.safe")
  if not ok then
    kong.log.err("oauth client scope: cjson.safe is not allowed (KONG_UNTRUSTED_LUA_SANDBOX_REQUIRES): refusing every JWT that mentions client_id or oauth_client")
  end
  local assistant = false
  -- Every word of the header that is a whole JWT, whatever the scheme's case or spacing: GoTrue
  -- takes (?i)^bearer, PostgREST and Storage a bearer of their own. Split first, then one anchored
  -- match per word: an unanchored search would cost O(n^2) on a long word without dots.
  for word in auth:gmatch("[^%s,]+") do
    local payload = word:match("^[%w%-_]+%.([%w%-_]+)%.[%w%-_]+$")
    if payload then
      local b64 = payload:gsub("%-", "+"):gsub("_", "/")
      local text = ngx.decode_base64(b64 .. string.rep("=", (4 - #b64 % 4) % 4))
      if text then
        if ok then
          local claims = cjson.decode(text)
          if type(claims) == "table" then
            local client = claims.client_id
            if (client ~= nil and client ~= cjson.null and client ~= "") or claims.role == "oauth_client" then
              assistant = true
            end
          end
        elseif text:find("client_id", 1, true) or text:find("oauth_client", 1, true) then
          assistant = true
        end
      end
    end
  end
  if assistant then
${allowed}    return kong.response.exit(403, { code = "oauth_client_token_scope", message = "This token was issued to an OAuth client: it opens only GET /auth/v1/user and /auth/v1/oauth/userinfo." })
  end
end`

/** What an OAuth client's token may still reach on auth-v1. */
const OAUTH_CLIENT_AUTH_ALLOWED = `    local method, path = kong.request.get_method(), kong.request.get_path()
    if (method == "GET" and path:match("^/auth/v1/user/?$")) or path:match("^/auth/v1/oauth/userinfo/?$") then
      return
    end
`

/** The rule above, as the post-function's first access chunk. */
export const oauthClientScope = (opts: { authRoute?: boolean } = {}) =>
  OAUTH_CLIENT_SCOPE_LUA(opts.authRoute ? OAUTH_CLIENT_AUTH_ALLOWED : '')

const REF = /^[a-z]{20}$/
const UUID = /^[a-z0-9]+$/
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const DASHBOARD_URL = /^http:\/\/[a-z0-9.-]+(:\d+)?\/?$/
const BASIC_AUTH_VALUE = /^[A-Za-z0-9._-]{8,128}$/

/**
 * Studio (all paths) on its own host, behind basic auth. The consumer is in no ACL group, so its
 * credentials open no project route, and no project key opens this one.
 */
function renderDashboard(d: DashboardOptions, domainSuffix: string) {
  if (!DASHBOARD_URL.test(d.url)) throw new Error('Kong: invalid dashboard url')
  if (!BASIC_AUTH_VALUE.test(d.username) || !BASIC_AUTH_VALUE.test(d.password))
    throw new Error('Kong: dashboard credentials must be 8-128 letters, digits, ".", "_" or "-"')
  const consumer = {
    username: 'dashboard',
    basicauth_credentials: [{ username: d.username, password: d.password }],
  }
  const service: KongService = {
    name: 'dashboard',
    url: `${d.url.replace(/\/+$/, '')}/`,
    // Studio's project delete waits for the control plane's DELETE, which runs every step.
    read_timeout: 180_000,
    write_timeout: 180_000,
    routes: [
      { name: 'dashboard', hosts: [dashboardHost(domainSuffix)], paths: ['/'], strip_path: true },
    ],
    plugins: [{ name: 'cors' }, { name: 'basic-auth', config: { hide_credentials: true } }],
  }
  return { consumer, service }
}

/** Renders the full declarative config. Throws on any value that does not look right. */
export function renderKongConfig(projects: GatewayProject[], opts: KongRenderOptions): KongConfig {
  const consumers: KongConfig['consumers'] = []
  const services: KongService[] = []
  const realtime = opts.realtimeUrl.replace(/\/+$/, '')

  for (const p of [...projects].sort((a, b) => a.ref.localeCompare(b.ref))) {
    if (!REF.test(p.ref)) throw new Error(`Kong: invalid ref ${JSON.stringify(p.ref)}`)
    if (!UUID.test(p.uuid)) throw new Error(`Kong: invalid service uuid for ${p.ref}`)
    if (!JWT.test(p.anonKey) || !JWT.test(p.serviceKey))
      throw new Error(`Kong: malformed API keys for ${p.ref}`)

    const host = `${p.ref}.${opts.domainSuffix}`
    const own = opts.publicHosts && Object.hasOwn(opts.publicHosts, p.ref) ? opts.publicHosts[p.ref] : undefined
    const hosts = own ? [host, own] : [host]
    const anon = `${p.ref}-anon`
    const admin = `${p.ref}-admin`
    consumers.push(
      { username: anon, keyauth_credentials: [{ key: p.anonKey }], acls: [{ group: anon }] },
      {
        username: `${p.ref}-service_role`,
        keyauth_credentials: [{ key: p.serviceKey }],
        acls: [{ group: admin }],
      }
    )

    const functions = `http://supabase-functions-${p.uuid}:9000`
    const auth = `http://supabase-auth-${p.uuid}:9999`
    const rest = `http://supabase-rest-${p.uuid}:3000`
    const storage = `http://supabase-storage-${p.uuid}:5000`
    const cors: Plugin = { name: 'cors' }
    const keyAuth: Plugin[] = [
      { name: 'key-auth', config: { hide_credentials: false } },
      { name: 'acl', config: { hide_groups_header: true, allow: [admin, anon] } },
    ]
    const authHeader: Plugin = {
      name: 'request-transformer',
      config: {
        add: { headers: [`Authorization: ${AUTH_EXPR}`] },
        replace: { headers: [`Authorization: ${AUTH_EXPR}`] },
      },
    }
    const forbidden: Plugin = {
      name: 'request-termination',
      config: { status_code: 403, message: 'Access is forbidden.' },
    }
    const add = (
      name: string,
      url: string,
      path: string,
      plugins: Plugin[],
      extra: { route?: Record<string, unknown>; service?: Partial<KongService> } = {}
    ) =>
      services.push({
        name: `${p.ref}-${name}`,
        url,
        ...extra.service,
        routes: [
          {
            name: `${p.ref}-${name}`,
            hosts,
            paths: [path],
            strip_path: true,
            ...extra.route,
          },
        ],
        plugins,
      })

    // Auth: the open endpoints (links in emails, OAuth, SAML, JWKS), then the keyed rest.
    for (const [name, path] of [
      ['auth-v1-open', '/verify'],
      ['auth-v1-open-callback', '/callback'],
      ['auth-v1-open-authorize', '/authorize'],
      ['auth-v1-open-jwks', '/.well-known/jwks.json'],
      ['auth-v1-open-sso-acs', '/sso/saml/acs'],
      ['auth-v1-open-sso-metadata', '/sso/saml/metadata'],
      // OAuth 2.1 server (sign-in from an AI assistant, MCP): the client registers itself, sends the
      // person to authorize and exchanges the code without a project key, as on Supabase Cloud.
      // Consent (/oauth/authorizations/*) stays keyed: only the project's own site calls it.
      ['auth-v1-open-oauth-register', '/oauth/clients/register'],
      ['auth-v1-open-oauth-authorize', '/oauth/authorize'],
      ['auth-v1-open-oauth-token', '/oauth/token'],
    ]) {
      add(name, auth + path, `/auth/v1${path}`, [cors])
    }
    // An OAuth client's token: only GET /user and /oauth/userinfo here (oauthClientScope).
    const scoped = (authRoute = false): Plugin => ({
      name: 'post-function',
      config: { access: [oauthClientScope({ authRoute })] },
    })
    add('auth-v1', `${auth}/`, '/auth/v1/', [cors, ...keyAuth, authHeader, scoped(true)])
    add(
      'well-known-oauth',
      `${auth}/.well-known/oauth-authorization-server`,
      '/.well-known/oauth-authorization-server',
      [cors]
    )
    // The same document where an MCP client looks for it: RFC 8414 puts the issuer's path
    // (`/auth/v1`, see GOTRUE_JWT_ISSUER in project-compose.yaml) after the well-known name.
    add(
      'well-known-oauth-auth-v1',
      `${auth}/.well-known/oauth-authorization-server`,
      '/.well-known/oauth-authorization-server/auth/v1',
      [cors]
    )

    add('rest-v1', `${rest}/`, '/rest/v1/', [cors, ...keyAuth, authHeader, scoped()])
    add('graphql-v1', `${rest}/rpc/graphql`, '/graphql/v1', [
      cors,
      ...keyAuth,
      {
        name: 'request-transformer',
        config: {
          add: { headers: ['Content-Profile: graphql_public', `Authorization: ${AUTH_EXPR}`] },
          replace: { headers: [`Authorization: ${AUTH_EXPR}`] },
        },
      },
      scoped(),
    ])

    // Realtime picks the tenant from the Host header's first label, so the host is preserved.
    const keepHost = { route: { preserve_host: true } }
    add(
      'realtime-v1-ws',
      `${realtime}/socket`,
      '/realtime/v1/',
      [
        cors,
        ...keyAuth,
        {
          name: 'request-transformer',
          config: { add: { headers: ['x-api-key:$(query_params.apikey)'] } },
        },
      ],
      keepHost
    )
    add('realtime-v1-rest-openapi', `${realtime}/api/openapi`, '/realtime/v1/api/openapi', [
      forbidden,
    ])
    add('realtime-v1-rest-tenants', `${realtime}/api/tenants`, '/realtime/v1/api/tenants', [
      forbidden,
    ])
    add(
      'realtime-v1-rest',
      `${realtime}/api`,
      '/realtime/v1/api',
      [cors, ...keyAuth, authHeader, scoped()],
      keepHost
    )

    // Storage checks the JWT itself and also serves S3 requests that carry no apikey.
    add(
      'storage-v1',
      `${storage}/`,
      '/storage/v1/',
      [
        cors,
        authHeader,
        {
          name: 'post-function',
          config: {
            access: [
              oauthClientScope(),
              'local auth = kong.request.get_header("authorization")\nif auth == nil or auth == "" or auth:find("^%s*$") then\n  kong.service.request.clear_header("authorization")\nend',
            ],
          },
        },
      ],
      {
        service: { connect_timeout: 60_000, read_timeout: 3_600_000, write_timeout: 3_600_000 },
        route: { request_buffering: false, response_buffering: false },
      }
    )

    // Edge Functions check the JWT themselves (verify_jwt per function, in the router) and answer
    // CORS themselves, as on the platform: no key-auth or cors plugin. A request may run 150 s.
    if (p.functions)
      add('functions-v1', `${functions}/`, '/functions/v1/', [scoped()], {
        service: { connect_timeout: 10_000, read_timeout: 150_000, write_timeout: 150_000 },
      })
  }
  if (opts.dashboard) {
    const { consumer, service } = renderDashboard(opts.dashboard, opts.domainSuffix)
    consumers.unshift(consumer)
    services.unshift(service)
  }
  return { _format_version: '3.0', consumers, services }
}

export interface Gateway {
  /** Renders the config from the registry and applies it. Runs are serialised. */
  sync(): Promise<void>
}

export type KongGatewayOptions = {
  adminUrl: string
  adminToken: string
  /** Every project Kong should route, read fresh from the registry on each sync. */
  load: () => Promise<GatewayProject[]>
  render: (projects: GatewayProject[]) => KongConfig
  log?: (event: string, fields: Record<string, unknown>) => void
}

const EMPTY_HASH = '00000000000000000000000000000000'

/**
 * Applies configs through Kong's admin API (which only answers requests with the
 * `x-admin-token` header, see platform-compose.yaml). The last config Kong accepted is kept in
 * memory with Kong's hash of it; reconcile() puts it back when Kong lost it (a restart starts
 * DB-less Kong empty) or drifted.
 */
export class KongGateway implements Gateway {
  private opts: KongGatewayOptions
  private queue: Promise<unknown> = Promise.resolve()
  private lastGood: { config: KongConfig; hash: string } | null = null
  private log: (event: string, fields: Record<string, unknown>) => void

  constructor(opts: KongGatewayOptions) {
    this.opts = opts
    this.log = opts.log ?? (() => {})
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => {})
    return run
  }

  private async admin(method: string, path: string, body?: unknown) {
    const res = await fetch(this.opts.adminUrl.replace(/\/+$/, '') + path, {
      method,
      headers: {
        'x-admin-token': this.opts.adminToken,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    return {
      status: res.status,
      json: (await res.json().catch(() => null)) as Record<string, unknown> | null,
    }
  }

  async currentHash(): Promise<string> {
    const res = await this.admin('GET', '/status')
    if (res.status !== 200) throw new Error(`Kong GET /status -> ${res.status}`)
    return String(res.json?.configuration_hash ?? EMPTY_HASH)
  }

  private async apply(config: KongConfig): Promise<void> {
    const res = await this.admin('POST', '/config?flatten_errors=1', config)
    if (res.status !== 201 && res.status !== 200) {
      // Only names and messages: the rejected entities themselves can hold API keys.
      const errors =
        (res.json?.flattened_errors as
          | {
              entity_type?: string
              entity_name?: string
              errors?: { field?: string; message?: string }[]
            }[]
          | undefined) ?? []
      const summary = errors
        .slice(0, 5)
        .map(
          (e) =>
            `${e.entity_type ?? '?'} ${e.entity_name ?? '?'}: ${(e.errors ?? []).map((x) => `${x.field ?? ''} ${x.message ?? ''}`.trim()).join(', ')}`
        )
        .join('; ')
      throw new Error(
        `Kong rejected the config (${res.status}): ${summary || String(res.json?.message ?? 'no details')}`
      )
    }
    this.lastGood = { config, hash: await this.currentHash() }
    this.log('kong.applied', {
      services: config.services.length,
      consumers: config.consumers.length,
      hash: this.lastGood.hash,
    })
  }

  sync(): Promise<void> {
    return this.serial(async () => {
      const config = this.opts.render(await this.opts.load())
      await this.apply(config)
    })
  }

  /** Re-applies when Kong's running config is not the last one applied. */
  reconcile(): Promise<void> {
    return this.serial(async () => {
      const hash = await this.currentHash()
      if (this.lastGood && hash === this.lastGood.hash) return
      this.log('kong.drift', { kong_hash: hash, last_applied: this.lastGood?.hash ?? null })
      try {
        await this.apply(this.opts.render(await this.opts.load()))
      } catch (err) {
        if (!this.lastGood) throw err
        this.log('kong.render_failed_using_last_good', { error: String(err) })
        await this.apply(this.lastGood.config)
      }
    })
  }
}
