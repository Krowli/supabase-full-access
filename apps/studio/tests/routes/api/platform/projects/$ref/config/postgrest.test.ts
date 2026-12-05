import { components } from 'api-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { POSTGRES_DATABASE } from '@/lib/api/self-hosted/constants'
import { Route } from '@/routes/api/platform/projects/$ref/config/postgrest'
import { mswServer } from '@/tests/lib/msw'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', () => ({
  IS_PLATFORM: false,
  API_URL: 'https://api.example.com',
}))

const { executeQuery } = vi.hoisted(() => ({ executeQuery: vi.fn() }))
vi.mock('@/lib/api/self-hosted/query', () => ({ executeQuery }))

/** The role settings the next read sees, as `pg_db_role_setting` hands them over. */
const withRoleSettings = (...settings: string[]) => {
  executeQuery.mockResolvedValue({
    data: settings.map((setting) => ({ setdatabase: 0, setting })),
    error: undefined,
  })
}

const call = (method: string, body?: unknown) =>
  callRoute(
    Route,
    new Request('http://localhost/api/platform/projects/default/config/postgrest', {
      method,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    }),
    { ref: 'default' }
  )

describe('/api/platform/projects/$ref/config/postgrest', () => {
  beforeEach(() => {
    // The handler does not hit the network; disable MSW so unrelated unhandled-request errors don't fire.
    mswServer.close()
    executeQuery.mockReset()
    withRoleSettings()
    vi.unstubAllEnvs()
    vi.stubEnv('PGRST_DB_EXTRA_SEARCH_PATH', undefined)
    vi.stubEnv('PGRST_DB_MAX_ROWS', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe('Method handling', () => {
    it.each(['POST', 'DELETE'] as const)('should return 405 for %s', async (method) => {
      const response = await call(method)

      expect(response.status).toBe(405)
      expect(await response.json()).toEqual({
        data: null,
        error: { message: `Method ${method} Not Allowed` },
      })
      expect(response.headers.get('Allow')).toBe('GET, PATCH')
    })
  })

  describe('GET', () => {
    it('answers with the settings the authenticator role carries, db_pool included', async () => {
      withRoleSettings(
        'pgrst.db_schemas=public,api',
        'pgrst.db_extra_search_path=public,extensions',
        'pgrst.db_max_rows=500'
      )

      const response = await call('GET')

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        db_anon_role: 'anon',
        db_extra_search_path: 'public,extensions',
        db_pool: null,
        db_schema: 'public,api',
        jwt_secret: expect.any(String),
        max_rows: 500,
        role_claim_key: '.role',
      })
    })

    it('has db_pool in the answer, which the client widens the GET type for', async () => {
      const response = await call('GET')

      expect(response.status).toBe(200)
      expect(await response.json()).toHaveProperty('db_pool', null)
    })

    it('writes nothing', async () => {
      await call('GET')

      expect(executeQuery).toHaveBeenCalledTimes(1)
      expect(executeQuery.mock.calls[0][0].query).not.toContain('ALTER ROLE')
    })
  })

  describe('PATCH', () => {
    it('writes the settings and answers with the config as it now stands', async () => {
      const body: components['schemas']['UpdatePostgrestConfigBody'] = {
        db_schema: 'public,graphql_public',
        db_extra_search_path: 'public,extensions',
        max_rows: 500,
        db_pool: 25,
      }

      executeQuery.mockResolvedValueOnce({ data: [], error: undefined })
      withRoleSettings(
        'pgrst.db_schemas="public, graphql_public"',
        'pgrst.db_extra_search_path="public, extensions"',
        'pgrst.db_max_rows=500'
      )

      const response = await call('PATCH', body)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        db_extra_search_path: 'public, extensions',
        db_pool: null,
        db_pool_acquisition_timeout: null,
        db_pool_max_idletime: null,
        db_pool_max_lifetime: null,
        db_schema: 'public, graphql_public',
        max_rows: 500,
      })

      // The pool size the body carried is accepted and dropped: it is not an in-database setting.
      expect(executeQuery.mock.calls[0][0].query).toBe(
        [
          `ALTER ROLE authenticator IN DATABASE "${POSTGRES_DATABASE}" SET pgrst.db_schemas = 'public, graphql_public';`,
          `ALTER ROLE authenticator IN DATABASE "${POSTGRES_DATABASE}" SET pgrst.db_extra_search_path = 'public, extensions';`,
          `ALTER ROLE authenticator IN DATABASE "${POSTGRES_DATABASE}" SET pgrst.db_max_rows = '500';`,
          `NOTIFY pgrst, 'reload config';`,
          `NOTIFY pgrst, 'reload schema';`,
        ].join('\n')
      )
    })

    it('refuses a schema name carrying SQL, and writes nothing', async () => {
      const response = await call('PATCH', { db_schema: 'public; drop table x' })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toMatch(/db_schema/)
      expect(executeQuery).not.toHaveBeenCalled()
    })

    it('refuses a max_rows the Data API could not serve, and writes nothing', async () => {
      const response = await call('PATCH', { max_rows: 0 })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toMatch(/max_rows/)
      expect(executeQuery).not.toHaveBeenCalled()
    })

    it('refuses a body that is not an object of settings', async () => {
      const response = await call('PATCH', [])

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toBe(
        'Body must be an object of Data API settings'
      )
      expect(executeQuery).not.toHaveBeenCalled()
    })

    it('turns a failure to write into a 500 rather than a 400', async () => {
      executeQuery.mockResolvedValue({ data: undefined, error: new Error('permission denied') })

      const response = await call('PATCH', { max_rows: 500 })

      expect(response.status).toBe(500)
    })
  })
})
