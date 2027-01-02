import { readFileSync } from 'node:fs'

import type { ProjectSecrets } from './secrets.ts'

/**
 * The Postgres majors a project can be made on. The template's database image is 15's; the runner
 * gives a project made on 17 its 17 image (src/runner/stack.ts). A project keeps its major for life:
 * its data directory is that major's.
 */
export const POSTGRES_VERSIONS = ['15', '17'] as const
export type PostgresVersion = (typeof POSTGRES_VERSIONS)[number]

/** Shared services as the project stacks reach them on the `coolify` network. */
export type SharedEndpoints = {
  /** The shared MinIO, e.g. http://minio-<platform-uuid>:9000. Each project gets bucket <ref>. */
  s3Endpoint: string
  s3Region: string
  /** The shared imgproxy, e.g. http://imgproxy-<platform-uuid>:8080. */
  imgproxyUrl: string
}

export type TemplateValues = {
  REF: string
  PUBLIC_URL: string
  S3_BUCKET: string
  S3_ENDPOINT: string
  S3_REGION: string
  IMGPROXY_URL: string
  /** The host directory with each project's settings files (src/project-dirs.ts). */
  PROJECTS_HOST_DIR: string
}

// Values land in list-style compose lines (`- KEY=value`), so only characters that cannot
// break YAML or start an interpolation are allowed.
const SAFE_VALUE = /^[A-Za-z0-9._:/-]*$/

export function loadTemplate(path: string): string {
  return readFileSync(path, 'utf8')
}

/** Replaces every {{NAME}}. Unknown names and unsafe values are errors, not silent blanks. */
export function renderTemplate(template: string, values: TemplateValues): string {
  return template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, name: string) => {
    if (!Object.hasOwn(values, name))
      throw new Error(`Template placeholder {{${name}}} has no value`)
    const value = values[name as keyof TemplateValues]
    if (!SAFE_VALUE.test(value))
      throw new Error(`Template value for {{${name}}} has unsafe characters`)
    return value
  })
}

/** Projects served on a host of their own instead of `<ref>.<suffix>` (PROJECT_PUBLIC_HOSTS), by ref. */
export type PublicHosts = Readonly<Record<string, string>>

const PUBLIC_REF = /^[a-z]{20}$/
const PUBLIC_HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/**
 * Reads PROJECT_PUBLIC_HOSTS, `<ref>=<host>` pairs separated by commas (e.g. a project moved to its own
 * domain). Anything else is an error, not a silent default: a wrong host would go into Auth's links.
 */
export function parsePublicHosts(value: string | undefined): PublicHosts {
  const out: Record<string, string> = {}
  for (const pair of (value ?? '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const [ref, host, ...rest] = pair.split('=')
    if (rest.length || !PUBLIC_REF.test(ref ?? '') || !PUBLIC_HOST.test(host ?? ''))
      throw new Error(`PROJECT_PUBLIC_HOSTS: ${JSON.stringify(pair)} is not <ref>=<lowercase host>`)
    if (Object.hasOwn(out, ref)) throw new Error(`PROJECT_PUBLIC_HOSTS: ${ref} is there twice`)
    out[ref] = host
  }
  return out
}

/** The host a project's public URLs use: its own one if it has one, else `<ref>.<suffix>`. */
export const projectHost = (ref: string, domainSuffix: string, publicHosts: PublicHosts = {}) =>
  Object.hasOwn(publicHosts, ref) ? publicHosts[ref] : `${ref}.${domainSuffix}`

export function templateValues(
  ref: string,
  domainSuffix: string,
  shared: SharedEndpoints,
  projectsHostDir: string,
  publicHosts: PublicHosts = {}
): TemplateValues {
  return {
    REF: ref,
    PUBLIC_URL: `https://${projectHost(ref, domainSuffix, publicHosts)}`,
    S3_BUCKET: ref,
    S3_ENDPOINT: shared.s3Endpoint,
    S3_REGION: shared.s3Region,
    IMGPROXY_URL: shared.imgproxyUrl,
    PROJECTS_HOST_DIR: projectsHostDir,
  }
}

/** The Coolify env vars the template reads as ${NAME}. Secrets go here, never into the compose. */
export function serviceEnvs(secrets: ProjectSecrets): Record<string, string> {
  return {
    PROJECT_DB_PASSWORD: secrets.db_password,
    PROJECT_JWT_SECRET: secrets.jwt_secret,
    PROJECT_ANON_KEY: secrets.anon_key,
    PROJECT_SERVICE_KEY: secrets.service_key,
    S3_ACCESS_KEY: secrets.s3_access_key,
    S3_SECRET_KEY: secrets.s3_secret_key,
  }
}
