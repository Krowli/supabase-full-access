import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { components } from 'api-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Route } from '@/routes/api/platform/auth/$ref/config'
import { mswServer } from '@/tests/lib/msw'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', () => ({
  IS_PLATFORM: false,
  API_URL: 'https://api.example.com',
}))

const ENV_FILE = '99_studio.env'
const STATE_FILE = 'auth-config.json'

function request(method: string, body?: unknown) {
  return callRoute(
    Route,
    new Request('http://localhost/api/platform/auth/default/config', {
      method,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    }),
    { ref: 'default' }
  )
}

describe('/api/platform/auth/$ref/config', () => {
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
    // The two mirrored settings this file asserts on, cleared so a GoTrue variable in the ambient
    // environment cannot decide the answer.
    vi.stubEnv('GOTRUE_SITE_URL', '')
    vi.stubEnv('GOTRUE_DISABLE_SIGNUP', '')
  })

  afterEach(() => {
    rmSync(stateDir, { recursive: true, force: true })
    rmSync(configDir, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })

  describe('Method handling', () => {
    it.each(['POST', 'DELETE'] as const)('should return 405 for %s', async (method) => {
      const response = await request(method)

      expect(response.status).toBe(405)
      expect(await response.json()).toEqual({
        data: null,
        error: { message: `Method ${method} Not Allowed` },
      })
      expect(response.headers.get('Allow')).toBe('GET, PATCH')
    })
  })

  describe('GET', () => {
    it('returns the config, with the mirrored GoTrue env in it', async () => {
      vi.stubEnv('GOTRUE_SITE_URL', 'https://mirrored.test')

      const response = await request('GET')

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data.SITE_URL).toBe('https://mirrored.test')
      expect(data.DISABLE_SIGNUP).toBe(false)
    })

    it('answers the magic-link switch, so the UI shows it', async () => {
      // `ProviderForm` hides the toggle when the key is missing. GoTrue enables magic links by
      // default, so the platform's "disabled" reads false until the UI turns them off.
      const response = await request('GET')

      expect(response.status).toBe(200)
      expect((await response.json()).EXTERNAL_EMAIL_MAGIC_LINK_DISABLED).toBe(false)
    })

    it('writes nothing', async () => {
      await request('GET')

      expect(existsSync(envFilePath())).toBe(false)
      expect(existsSync(join(stateDir, STATE_FILE))).toBe(false)
    })
  })

  describe('PATCH', () => {
    it('saves the settings and answers with the config as it now stands', async () => {
      const body: components['schemas']['UpdateGoTrueConfigBody'] = {
        SITE_URL: 'https://x.test',
        DISABLE_SIGNUP: true,
      }

      const response = await request('PATCH', body)

      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data.SITE_URL).toBe('https://x.test')
      expect(data.DISABLE_SIGNUP).toBe(true)

      expect(readFileSync(envFilePath(), 'utf8')).toContain('GOTRUE_SITE_URL="https://x.test"')
      expect(JSON.parse(readFileSync(join(stateDir, STATE_FILE), 'utf8'))).toEqual(body)
    })

    it('turns magic links off in GoTrue, which spells the switch the other way round', async () => {
      const response = await request('PATCH', { EXTERNAL_EMAIL_MAGIC_LINK_DISABLED: true })

      expect(response.status).toBe(200)
      expect((await response.json()).EXTERNAL_EMAIL_MAGIC_LINK_DISABLED).toBe(true)
      expect(readFileSync(envFilePath(), 'utf8')).toContain(
        'GOTRUE_EXTERNAL_EMAIL_MAGIC_LINK_ENABLED="false"'
      )
    })

    it('refuses a redirect glob GoTrue would panic on, and leaves the env file alone', async () => {
      await request('PATCH', { SITE_URL: 'https://x.test' })
      const envBefore = readFileSync(envFilePath(), 'utf8')

      const response = await request('PATCH', { URI_ALLOW_LIST: 'https://a.test/[unbalanced' })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toMatch(/URI_ALLOW_LIST/)
      expect(readFileSync(envFilePath(), 'utf8')).toBe(envBefore)
    })

    it('refuses a body that is not an object of settings', async () => {
      const response = await request('PATCH', [])

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toBe('Body must be an object of auth settings')
    })
  })
})
