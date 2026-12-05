import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_PROJECT } from '@/lib/constants/api'
import { Route as OrgProjectsRoute } from '@/routes/api/platform/organizations/$slug/projects'
import { Route as QueryRoute } from '@/routes/api/platform/pg-meta/$ref/query/index'
import { Route as ProfileRoute } from '@/routes/api/platform/profile/index'
import { Route as ProjectRoute } from '@/routes/api/platform/projects/$ref/index'
import { Route as SettingsRoute } from '@/routes/api/platform/projects/$ref/settings'
import { Route as StatusRoute } from '@/routes/api/platform/projects/$ref/status'
import { Route as ProjectsRoute } from '@/routes/api/platform/projects/index'
import { mswServer } from '@/tests/lib/msw'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/constants')>()),
  IS_PLATFORM: false,
}))

/**
 * The routes the project switcher reads (deploy/platform/SPEC.md M2): the project lists, the
 * profile's organization, a project's detail and its status. Without a registry each answers for
 * `default` alone, as before; with one, for every project in it.
 */

const project = (ref: string, name: string) => ({
  name,
  env: {
    POSTGRES_HOST: `supabase-db-${ref}`,
    POSTGRES_PASSWORD: `${ref}-db-password`,
    SUPABASE_URL: `https://${ref}.example.test`,
    SUPABASE_PUBLIC_URL: `https://${ref}.example.test`,
    SUPABASE_ANON_KEY: `${ref}-anon`,
    SUPABASE_SERVICE_KEY: `${ref}-service`,
    AUTH_JWT_SECRET: `${ref}-jwt-secret-with-at-least-32-characters`,
  },
})

type Route = Parameters<typeof callRoute>[0]

const PATHS = new Map<Route, string>([
  [OrgProjectsRoute, '/organizations/$slug/projects'],
  [QueryRoute, '/pg-meta/$ref/query'],
  [ProfileRoute, '/profile'],
  [ProjectRoute, '/projects/$ref'],
  [SettingsRoute, '/projects/$ref/settings'],
  [StatusRoute, '/projects/$ref/status'],
  [ProjectsRoute, '/projects'],
])

/**
 * Calls `route` and reads its JSON answer. `query` holds the path parameters (`ref`, `slug`) and
 * the query string together, the way a Next.js API route received them.
 */
const call = async (
  route: Route,
  {
    method = 'GET',
    query = {},
    headers = {},
    body,
  }: {
    method?: string
    query?: Record<string, string>
    headers?: Record<string, string>
    body?: unknown
  } = {}
) => {
  const { ref, slug, ...search } = query
  const params = { ...(ref !== undefined && { ref }), ...(slug !== undefined && { slug }) }
  const path = PATHS.get(route)!.replace('$ref', ref).replace('$slug', slug)
  const url = `http://localhost/api/platform${path}?${new URLSearchParams(search)}`
  const response = await callRoute(
    route,
    new Request(url, {
      method,
      headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    params
  )
  return { status: response.status, headers: response.headers, body: await response.json() }
}

const refs = (projects: { ref: string }[]) => projects.map(({ ref }) => ref)

let dir: string

const useRegistry = () => {
  const registry = join(dir, 'registry.json')
  writeFileSync(
    registry,
    JSON.stringify({
      projects: {
        default: {},
        alpha: project('alpha', 'Alpha shop'),
        beta: project('beta', 'Beta blog'),
      },
    })
  )
  vi.stubEnv('STUDIO_PROJECT_REGISTRY', registry)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'project-switcher-'))
  vi.stubEnv('STUDIO_PROJECT_REGISTRY', undefined)
  vi.stubEnv('STUDIO_PROJECT_REGISTRY_URL', undefined)
  vi.stubEnv('STUDIO_DEFAULT_PROJECT', undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

describe('without a registry', () => {
  it('lists default alone, as a bare array, as before', async () => {
    const res = await call(ProjectsRoute)
    expect(res.body).toEqual([DEFAULT_PROJECT])
  })

  it('pages the same list for a Version 2 caller', async () => {
    const res = await call(ProjectsRoute, { headers: { version: '2' } })
    expect(res.body).toMatchObject({
      pagination: { count: 1, limit: 100, offset: 0 },
      projects: [
        { ref: 'default', name: DEFAULT_PROJECT.name, organization_slug: 'default-org-slug' },
      ],
    })
  })

  it('lists default in the organization', async () => {
    const res = await call(OrgProjectsRoute, { query: { slug: 'default-org-slug' } })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      pagination: { count: 1, limit: 100, offset: 0 },
      projects: [
        {
          cloud_provider: 'localhost',
          databases: [
            {
              cloud_provider: 'localhost',
              identifier: 'default',
              region: 'local',
              status: 'ACTIVE_HEALTHY',
              type: 'PRIMARY',
            },
          ],
          inserted_at: DEFAULT_PROJECT.inserted_at,
          integration_source: null,
          is_branch: false,
          name: DEFAULT_PROJECT.name,
          ref: 'default',
          region: 'local',
          status: 'ACTIVE_HEALTHY',
        },
      ],
    })
  })

  it('reports default as running', async () => {
    const res = await call(StatusRoute, { query: { ref: 'default' } })
    expect(res.body).toEqual({ status: 'ACTIVE_HEALTHY' })
  })

  it('keeps the profile organization on default', async () => {
    const res = await call(ProfileRoute)
    expect(res.body.organizations[0].projects).toEqual([
      { ...DEFAULT_PROJECT, connectionString: '' },
    ])
  })
})

describe('with a registry', () => {
  beforeEach(useRegistry)

  it('lists every project as a bare array', async () => {
    const res = await call(ProjectsRoute)
    expect(refs(res.body)).toEqual(['default', 'alpha', 'beta'])
  })

  it('pages, sorts and searches for a Version 2 caller', async () => {
    const page = async (query: Record<string, string>) =>
      (await call(ProjectsRoute, { query, headers: { version: '2' } })).body

    expect(refs((await page({})).projects)).toEqual(['alpha', 'beta', 'default'])
    expect(refs((await page({ sort: 'name_desc' })).projects)).toEqual(['default', 'beta', 'alpha'])
    expect(await page({ limit: '1', offset: '1' })).toMatchObject({
      pagination: { count: 3, limit: 1, offset: 1 },
      projects: [{ ref: 'beta' }],
    })
    expect(refs((await page({ search: 'BLOG' })).projects)).toEqual(['beta'])
    expect(refs((await page({ search: 'alp' })).projects)).toEqual(['alpha'])
  })

  it('lists every project in the organization, each with itself as its primary database', async () => {
    const res = await call(OrgProjectsRoute, { query: { slug: 'default-org-slug' } })
    const { pagination, projects } = res.body

    expect(pagination).toEqual({ count: 3, limit: 100, offset: 0 })
    expect(
      projects.map(
        ({
          ref,
          name,
          databases,
        }: {
          ref: string
          name: string
          databases: { identifier: string }[]
        }) => [ref, name, databases[0].identifier]
      )
    ).toEqual([
      ['alpha', 'Alpha shop', 'alpha'],
      ['beta', 'Beta blog', 'beta'],
      ['default', DEFAULT_PROJECT.name, 'default'],
    ])
  })

  it('filters the organization list by status', async () => {
    const res = await call(OrgProjectsRoute, {
      query: { slug: 'default-org-slug', statuses: 'COMING_UP' },
    })
    expect(res.body.projects).toEqual([])
  })

  it('filters both lists by refs', async () => {
    const query = { slug: 'default-org-slug', refs: 'beta,nope,default' }
    expect(refs((await call(OrgProjectsRoute, { query })).body.projects)).toEqual([
      'beta',
      'default',
    ])
    const page = await call(ProjectsRoute, { query: { refs: 'alpha' }, headers: { version: '2' } })
    expect(refs(page.body.projects)).toEqual(['alpha'])
  })

  it('answers 404 for another organization', async () => {
    const res = await call(OrgProjectsRoute, { query: { slug: 'someone-else' } })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({
      error: { message: 'Organization someone-else not found' },
    })
  })

  it('reports each project status, and 404 for one it does not hold', async () => {
    expect((await call(StatusRoute, { query: { ref: 'beta' } })).body).toEqual({
      status: 'ACTIVE_HEALTHY',
    })
    expect((await call(StatusRoute, { query: { ref: 'nope' } })).status).toBe(404)
  })

  it('puts every project in the profile organization', async () => {
    const res = await call(ProfileRoute)
    const projects = res.body.organizations[0].projects
    expect(projects.map(({ ref, name }: { ref: string; name: string }) => [ref, name])).toEqual([
      ['default', DEFAULT_PROJECT.name],
      ['alpha', 'Alpha shop'],
      ['beta', 'Beta blog'],
    ])
    expect(projects[1]).toMatchObject({ connectionString: '', organization_id: 1 })
  })

  it('reports the project detail with its registry status', async () => {
    const res = await call(ProjectRoute, { query: { ref: 'alpha' } })
    expect(res.body).toMatchObject({
      ref: 'alpha',
      name: 'Alpha shop',
      status: 'ACTIVE_HEALTHY',
      restUrl: 'https://alpha.example.test/rest/v1/',
    })
  })

  it.each(['POST', 'DELETE'] as const)('refuses %s on the new routes', async (method) => {
    expect((await call(StatusRoute, { method, query: { ref: 'alpha' } })).status).toBe(405)
    expect(
      (await call(OrgProjectsRoute, { method, query: { slug: 'default-org-slug' } })).status
    ).toBe(405)
  })
})

describe('with the control plane as the registry', () => {
  const REF = 'buildingbuildingbuil'

  beforeEach(() => {
    const base = `http://cp-${Math.random().toString(36).slice(2)}.test`
    vi.stubEnv('STUDIO_PROJECT_REGISTRY_URL', base)
    vi.stubEnv('STUDIO_PROJECT_REGISTRY_TOKEN', 'token')
    vi.stubEnv('STUDIO_PROJECT_DOMAIN_SUFFIX', 'example.test')
    mswServer.use(
      http.get(`${base}/projects`, () =>
        HttpResponse.json([
          {
            ref: REF,
            name: 'Still building',
            status: 'CREATING',
            coolify_service_uuid: null,
            created_at: '2026-10-12T10:00:00.000Z',
          },
        ])
      )
    )
  })

  it('shows a project that is still being created as coming up', async () => {
    expect((await call(StatusRoute, { query: { ref: REF } })).body).toEqual({
      status: 'COMING_UP',
    })
    expect((await call(ProjectRoute, { query: { ref: REF } })).body).toMatchObject({
      ref: REF,
      name: 'Still building',
      status: 'COMING_UP',
      inserted_at: '2026-10-12T10:00:00.000Z',
    })
    const { projects } = (
      await call(OrgProjectsRoute, {
        query: { slug: 'default-org-slug', statuses: 'COMING_UP' },
      })
    ).body
    expect(projects.map(({ ref }: { ref: string }) => ref)).toEqual([REF])
  })

  it('answers its database reads 503 "not ready yet" until its stack exists', async () => {
    const res = await call(SettingsRoute, { query: { ref: REF } })
    expect(res.status).toBe(503)
    expect(res.headers.get('Retry-After')).toBe('5')
    expect(res.body).toEqual({
      error: {
        message: `Project ${REF} is not ready yet (COMING_UP): its stack is still being set up and has no POSTGRES_HOST. Try again in a few seconds`,
      },
    })

    const queryRes = await call(QueryRoute, {
      method: 'POST',
      query: { ref: REF },
      body: { query: 'select 1' },
    })
    expect(queryRes.status).toBe(503)
    expect(queryRes.body.error.message).toMatch(/not ready yet \(COMING_UP\)/)
  })

  describe('on a platform stack, where no stack backs default (STUDIO_DEFAULT_PROJECT=none)', () => {
    beforeEach(() => {
      vi.stubEnv('STUDIO_DEFAULT_PROJECT', 'none')
    })

    it('leaves default out of every list', async () => {
      expect(refs((await call(ProjectsRoute)).body)).toEqual([REF])
      const { projects } = (await call(OrgProjectsRoute, { query: { slug: 'default-org-slug' } }))
        .body
      expect(refs(projects)).toEqual([REF])
      const profile = (await call(ProfileRoute)).body
      expect(refs(profile.organizations[0].projects)).toEqual([REF])
    })

    it('still answers the detail of default, as REMOVED and without an endpoint', async () => {
      const res = await call(ProjectRoute, { query: { ref: 'default' } })
      expect(res.status).toBe(200)
      expect(res.body).toMatchObject({ ref: 'default', status: 'REMOVED', restUrl: '' })
    })

    it("refuses default's database instead of using the container's", async () => {
      vi.stubEnv('POSTGRES_HOST', 'db')
      const res = await call(SettingsRoute, { query: { ref: 'default' } })
      expect(res.status).toBe(500)
      expect(res.body.error.message).toMatch(/default has no stack here/)
    })
  })
})
