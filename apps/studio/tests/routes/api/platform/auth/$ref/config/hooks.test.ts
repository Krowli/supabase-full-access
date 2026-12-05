import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { components } from 'api-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Route } from '@/routes/api/platform/auth/$ref/config/hooks'
import { mswServer } from '@/tests/lib/msw'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', () => ({
  IS_PLATFORM: false,
  API_URL: 'https://api.example.com',
}))

const ENV_FILE = '99_studio.env'

function request(method: string, body?: unknown) {
  return callRoute(
    Route,
    new Request('http://localhost/api/platform/auth/default/config/hooks', {
      method,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    }),
    { ref: 'default' }
  )
}

describe('/api/platform/auth/$ref/config/hooks', () => {
  let stateDir: string
  let configDir: string

  const envFilePath = () => join(configDir, ENV_FILE)

  beforeEach(() => {
    // The handler does not hit the network; disable MSW so unrelated unhandled-request errors don't fire.
    mswServer.close()
    vi.unstubAllEnvs()

    stateDir = mkdtempSync(join(tmpdir(), 'studio-auth-state-'))
    configDir = mkdtempSync(join(tmpdir(), 'studio-gotrue-config-'))
    vi.stubEnv('STUDIO_AUTH_STATE_DIR', stateDir)
    vi.stubEnv('GOTRUE_CONFIG_DIR', configDir)
  })

  afterEach(() => {
    rmSync(stateDir, { recursive: true, force: true })
    rmSync(configDir, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })

  describe('Method handling', () => {
    it.each(['GET', 'POST', 'DELETE'] as const)('should return 405 for %s', async (method) => {
      const response = await request(method)

      expect(response.status).toBe(405)
      expect(await response.json()).toEqual({
        data: null,
        error: { message: `Method ${method} Not Allowed` },
      })
      expect(response.headers.get('Allow')).toBe('PATCH')
    })
  })

  describe('PATCH', () => {
    it('saves a hook and renders it into the file GoTrue watches', async () => {
      const body: components['schemas']['UpdateGoTrueConfigHooksBody'] = {
        HOOK_SEND_EMAIL_URI: 'pg-functions://postgres/public/send_email',
        HOOK_SEND_EMAIL_ENABLED: true,
      }

      const response = await request('PATCH', body)

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data.HOOK_SEND_EMAIL_URI).toBe('pg-functions://postgres/public/send_email')
      expect(data.HOOK_SEND_EMAIL_ENABLED).toBe(true)

      const env = readFileSync(envFilePath(), 'utf8')
      expect(env).toContain(
        'GOTRUE_HOOK_SEND_EMAIL_URI="pg-functions://postgres/public/send_email"'
      )
      expect(env).toContain('GOTRUE_HOOK_SEND_EMAIL_ENABLED="true"')
    })

    it('refuses a key that is not a hook setting, and writes nothing', async () => {
      const response = await request('PATCH', {
        HOOK_SEND_EMAIL_ENABLED: true,
        SITE_URL: 'https://x.test',
      })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toBe('Not an auth hook setting: SITE_URL')
      expect(existsSync(envFilePath())).toBe(false)
    })

    it('refuses a hook URI GoTrue could not reach', async () => {
      const response = await request('PATCH', {
        HOOK_SEND_EMAIL_URI: 'pg-functions://postgres/public',
      })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toMatch(/HOOK_SEND_EMAIL_URI/)
      expect(existsSync(envFilePath())).toBe(false)
    })

    it('refuses a body that is not an object', async () => {
      const response = await request('PATCH', [])

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toBe('Body must be an object of hook settings')
    })
  })
})
