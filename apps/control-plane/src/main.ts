import pg from 'pg'

import { loadConfig } from './config.ts'
import { createCoolifyClient, resolveCoolifyTarget, type Coolify } from './coolify.ts'
import { KongGateway, dashboardHost, renderKongConfig, type GatewayProject } from './kong.ts'
import { createMinioStorage } from './minio.ts'
import { createProjectDirs } from './project-dirs.ts'
import { Provisioner, routedProjects } from './provisioner.ts'
import { createPgRegistry, migrate } from './registry.ts'
import { createRunnerClient } from './runner-client.ts'
import { createApp } from './server.ts'
import { loadTemplate, renderTemplate, serviceEnvs, templateValues } from './template.ts'
import { createRealtimeTenants, createSupavisorTenants, noTenants } from './tenants.ts'

const config = loadConfig()
const log = (event: string, fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }))

// The project stacks run through Coolify's API, or through the platform's runner (no Coolify).
let stacks: Coolify
if (config.stackBackend === 'runner') {
  stacks = createRunnerClient(config.runner)
  log('stacks.backend', { backend: 'runner', url: config.runner.url })
} else {
  const coolifyTarget = await resolveCoolifyTarget(config.coolify)
  log('coolify.target', {
    project: coolifyTarget.projectUuid,
    server: coolifyTarget.serverUuid,
    environment: coolifyTarget.environment,
  })
  stacks = createCoolifyClient(coolifyTarget)
}

const pool = new pg.Pool({ connectionString: config.registryDatabaseUrl, max: 5 })
await migrate(pool)
const registry = createPgRegistry(pool, config.secretsKey)

const gateway = new KongGateway({
  ...config.kong,
  load: async () => {
    const out: GatewayProject[] = []
    for (const p of routedProjects(await registry.list())) {
      const secrets = await registry.getSecrets(p.ref)
      if (!secrets) throw new Error(`Secrets for ${p.ref} are missing`)
      out.push({
        ref: p.ref,
        uuid: p.coolify_service_uuid!,
        anonKey: secrets.anon_key,
        serviceKey: secrets.service_key,
        functions: p.functions,
      })
    }
    return out
  },
  render: (projects) =>
    renderKongConfig(projects, {
      domainSuffix: config.domainSuffix,
      publicHosts: config.publicHosts,
      realtimeUrl: config.realtimeUrl,
      dashboard: config.dashboard,
    }),
  log,
})

const template = loadTemplate(config.templatePath)
const admin = { adminJwtSecret: config.adminJwtSecret }
const provisioner = new Provisioner({
  registry,
  coolify: stacks,
  renderCompose: (ref) =>
    renderTemplate(
      template,
      templateValues(
        ref,
        config.domainSuffix,
        config.projectShared,
        config.projectsHostDir,
        config.publicHosts
      )
    ),
  serviceEnvs,
  storage: createMinioStorage(config.minio),
  projectDirs: createProjectDirs(config.projectsHostDir),
  pooler: createSupavisorTenants({ url: config.supavisorUrl, ...admin }),
  realtime: config.realtimeEnabled
    ? createRealtimeTenants({ url: config.realtimeUrl, ...admin })
    : noTenants,
  gateway,
  healthTimeoutMs: config.healthTimeoutMs,
  pollIntervalMs: config.pollIntervalMs,
  newProjectPostgres: config.newProjectPostgres,
  log,
})

// DB-less Kong starts empty after a restart; put the config back within one interval.
const reconcile = () =>
  gateway.reconcile().catch((err: unknown) => log('kong.reconcile_failed', { error: String(err) }))
await reconcile()
const timer = setInterval(reconcile, config.kongReconcileMs)

const resumed = await provisioner.resumeInterrupted()
if (resumed.length) log('provision.resumed', { refs: resumed })

const server = createApp({
  registry,
  provisioner,
  apiToken: config.apiToken,
  domainSuffix: config.domainSuffix,
  publicHosts: config.publicHosts,
  extraHosts: config.dashboard ? [dashboardHost(config.domainSuffix)] : [],
})
server.listen(config.port, () => log('server.listening', { port: config.port }))

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    clearInterval(timer)
    server.close()
    void pool.end().finally(() => process.exit(0))
  })
}
