import { resolve } from 'node:path'

import type { CoolifyTargetConfig } from './coolify.ts'
import type { DashboardOptions } from './kong.ts'
import type { RunnerConfig } from './runner-client.ts'
import { parseSecretsKey } from './secrets.ts'
import {
  parsePublicHosts,
  POSTGRES_VERSIONS,
  type PostgresVersion,
  type PublicHosts,
  type SharedEndpoints,
} from './template.ts'

function postgresVersion(value: string): PostgresVersion {
  if (!(POSTGRES_VERSIONS as readonly string[]).includes(value))
    throw new Error(`NEW_PROJECT_POSTGRES_VERSION must be one of ${POSTGRES_VERSIONS.join(', ')}`)
  return value as PostgresVersion
}

export type Config = {
  port: number
  /**
   * Who runs the project stacks: Coolify (its API, the default) or the platform's runner
   * (src/runner, Docker on this server, no Coolify). STACK_BACKEND=runner.
   */
  stackBackend: 'coolify' | 'runner'
  coolify: CoolifyTargetConfig
  runner: RunnerConfig
  registryDatabaseUrl: string
  secretsKey: Buffer
  apiToken: string
  domainSuffix: string
  /** Projects on a public host of their own (PROJECT_PUBLIC_HOSTS, `<ref>=<host>,…`), by ref. */
  publicHosts: PublicHosts
  /**
   * Where each project's settings files live on the host (src/project-dirs.ts). The platform
   * compose binds it into this container at the same path.
   */
  projectsHostDir: string
  /** Shared services as project stacks reach them (rendered into each project compose). */
  projectShared: SharedEndpoints
  /** Shared services as the control plane reaches them (same Coolify service network). */
  kong: { adminUrl: string; adminToken: string }
  supavisorUrl: string
  realtimeUrl: string
  /** false (REALTIME_ENABLED=false): the platform runs without Realtime; projects get no tenant. */
  realtimeEnabled: boolean
  /**
   * The Postgres major of new projects that do not name one (NEW_PROJECT_POSTGRES_VERSION, default
   * 15). 17 needs the runner with its Postgres 17 image (PROJECT_POSTGRES17_IMAGE there).
   */
  newProjectPostgres: PostgresVersion
  adminJwtSecret: string
  minio: { url: string; rootUser: string; rootPassword: string }
  /** Studio, routed by Kong at studio.<suffix> with basic auth, when DASHBOARD_URL is set. */
  dashboard?: DashboardOptions
  templatePath: string
  healthTimeoutMs: number
  pollIntervalMs: number
  kongReconcileMs: number
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const missing: string[] = []
  const req = (name: string) => {
    const value = env[name]
    if (!value) missing.push(name)
    return value ?? ''
  }

  const stackBackend = env.STACK_BACKEND || 'coolify'
  if (stackBackend !== 'coolify' && stackBackend !== 'runner')
    throw new Error(`STACK_BACKEND is coolify or runner, not ${stackBackend}`)
  const useCoolify = stackBackend === 'coolify'
  // Project and server: explicit, or taken from the platform's own Coolify application
  // (resolveCoolifyTarget in src/coolify.ts). Not needed with the runner.
  const coolify: CoolifyTargetConfig = {
    url: useCoolify ? req('COOLIFY_URL') : (env.COOLIFY_URL ?? ''),
    token: useCoolify ? req('COOLIFY_TOKEN') : (env.COOLIFY_TOKEN ?? ''),
    projectUuid: env.COOLIFY_PROJECT_UUID || undefined,
    serverUuid: env.COOLIFY_SERVER_UUID || undefined,
    resourceUuid: env.COOLIFY_RESOURCE_UUID || undefined,
    environment: env.COOLIFY_ENVIRONMENT || 'projects',
  }
  const runner: RunnerConfig = {
    url: env.RUNNER_URL ?? 'http://runner:8080',
    token: useCoolify ? (env.RUNNER_TOKEN ?? '') : req('RUNNER_TOKEN'),
  }
  const config = {
    port: Number(env.PORT ?? 8080),
    stackBackend: stackBackend as Config['stackBackend'],
    coolify,
    runner,
    registryDatabaseUrl: req('REGISTRY_DATABASE_URL'),
    rawKey: req('PLATFORM_SECRETS_KEY'),
    apiToken: req('CONTROL_PLANE_TOKEN'),
    domainSuffix: req('PROJECT_DOMAIN_SUFFIX'),
    publicHosts: parsePublicHosts(env.PROJECT_PUBLIC_HOSTS),
    projectsHostDir: req('PROJECTS_HOST_DIR'),
    projectShared: {
      s3Endpoint: req('PROJECT_S3_ENDPOINT'),
      s3Region: env.PROJECT_S3_REGION ?? 'us-east-1',
      imgproxyUrl: req('PROJECT_IMGPROXY_URL'),
    },
    kong: {
      adminUrl: env.KONG_ADMIN_URL ?? 'http://kong:8001',
      adminToken: req('KONG_ADMIN_TOKEN'),
    },
    supavisorUrl: env.SUPAVISOR_URL ?? 'http://supavisor:4000',
    realtimeUrl: env.REALTIME_URL ?? 'http://realtime:4000',
    realtimeEnabled: env.REALTIME_ENABLED !== 'false',
    newProjectPostgres: postgresVersion(env.NEW_PROJECT_POSTGRES_VERSION ?? '15'),
    adminJwtSecret: req('PLATFORM_ADMIN_JWT_SECRET'),
    minio: {
      url: env.MINIO_URL ?? 'http://minio:9000',
      rootUser: req('MINIO_ROOT_USER'),
      rootPassword: req('MINIO_ROOT_PASSWORD'),
    },
    dashboard: env.DASHBOARD_URL
      ? {
          url: env.DASHBOARD_URL,
          username: req('DASHBOARD_USERNAME'),
          password: req('DASHBOARD_PASSWORD'),
        }
      : undefined,
  }
  if (missing.length) throw new Error(`Missing env: ${missing.join(', ')}`)

  const { rawKey, ...rest } = config
  return {
    ...rest,
    secretsKey: parseSecretsKey(rawKey),
    templatePath:
      env.PROJECT_TEMPLATE_PATH ??
      resolve(import.meta.dirname, '../../../deploy/platform/project-compose.yaml'),
    healthTimeoutMs: Number(env.PROVISION_TIMEOUT_SECONDS ?? 600) * 1000,
    pollIntervalMs: 5000,
    kongReconcileMs: 15_000,
  }
}
