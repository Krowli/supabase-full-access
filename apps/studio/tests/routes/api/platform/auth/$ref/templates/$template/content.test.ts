import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { updateAuthConfig } from '@/lib/api/self-hosted/auth-config'
import { Route } from '@/routes/api/platform/auth/$ref/templates/$template/content'
import { mswServer } from '@/tests/lib/msw'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', () => ({
  IS_PLATFORM: false,
  API_URL: 'https://api.example.com',
}))

const TEMPLATE_HTML = '<h1>{{ .Token }}</h1>'

function request(method: string, template: string) {
  return callRoute(
    Route,
    new Request(`http://localhost/api/platform/auth/default/templates/${template}/content`, {
      method,
    }),
    { ref: 'default', template }
  )
}

describe('/api/platform/auth/$ref/templates/$template/content', () => {
  let stateDir: string
  let configDir: string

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
    it.each(['POST', 'DELETE'] as const)('should return 405 for %s', async (method) => {
      const response = await request(method, 'magic_link')

      expect(response.status).toBe(405)
      expect(await response.json()).toEqual({
        data: null,
        error: { message: `Method ${method} Not Allowed` },
      })
      expect(response.headers.get('Allow')).toBe('GET')
    })
  })

  describe('GET', () => {
    it('serves the saved body as HTML, uncached', async () => {
      await updateAuthConfig({ MAILER_TEMPLATES_MAGIC_LINK_CONTENT: TEMPLATE_HTML })

      const response = await request('GET', 'magic_link')

      expect(response.status).toBe(200)
      expect(await response.text()).toBe(TEMPLATE_HTML)
      expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
      // The next save changes the answer, and GoTrue re-fetches per email.
      expect(response.headers.get('Cache-Control')).toBe('no-store')
    })

    it('answers 404 for a template nobody has customised', async () => {
      const response = await request('GET', 'magic_link')

      expect(response.status).toBe(404)
      expect((await response.json()).error.message).toBe('Template not customised')
    })

    it('answers 404 for an id that is not a template', async () => {
      const response = await request('GET', 'not_a_template')

      expect(response.status).toBe(404)
      expect((await response.json()).error.message).toBe('Unknown template')
    })

    it('does not leak one template body under another id', async () => {
      await updateAuthConfig({ MAILER_TEMPLATES_MAGIC_LINK_CONTENT: TEMPLATE_HTML })

      const response = await request('GET', 'recovery')

      expect(response.status).toBe(404)
      expect((await response.json()).error.message).toBe('Template not customised')
    })
  })
})
