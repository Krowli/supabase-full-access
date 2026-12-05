import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { createCredential } from '@/lib/api/self-hosted/service-config/storage'
import { Route } from '@/routes/api/platform/storage/$ref/credentials/$id'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', () => ({
  IS_PLATFORM: false,
  API_URL: 'https://api.example.com',
}))

const call = (method: string, params: Record<string, string>) =>
  callRoute(
    Route,
    new Request(`http://localhost/api/platform/storage/default/credentials/${params.id ?? ''}`, {
      method,
    }),
    params
  )

describe('/api/platform/storage/$ref/credentials/$id', () => {
  let stateDir: string
  let configDir: string
  let warnSpy: MockInstance<(...args: unknown[]) => void>

  const envFile = () => readFileSync(join(configDir, 'storage.env'), 'utf8')

  const del = (id: string) => call('DELETE', { ref: 'default', id })

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stateDir = mkdtempSync(join(tmpdir(), 'studio-s3-revoke-state-'))
    configDir = mkdtempSync(join(tmpdir(), 'studio-s3-revoke-env-'))
    vi.unstubAllEnvs()
    vi.stubEnv('STUDIO_AUTH_STATE_DIR', stateDir)
    vi.stubEnv('STORAGE_CONFIG_DIR', configDir)
    vi.stubEnv('S3_PROTOCOL_ACCESS_KEY_ID', undefined)
    vi.stubEnv('S3_PROTOCOL_ACCESS_KEY_SECRET', undefined)
  })

  afterEach(() => {
    rmSync(stateDir, { recursive: true, force: true })
    rmSync(configDir, { recursive: true, force: true })
    warnSpy.mockRestore()
    vi.unstubAllEnvs()
  })

  describe('Method handling', () => {
    it.each(['GET', 'POST', 'PATCH'] as const)('should return 405 for %s', async (method) => {
      const response = await call(method, { ref: 'default', id: 'env' })

      expect(response.status).toBe(405)
      expect(await response.json()).toEqual({
        data: null,
        error: { message: `Method ${method} Not Allowed` },
      })
      expect(response.headers.get('Allow')).toBe('DELETE')
    })
  })

  describe('DELETE', () => {
    it('answers 204 with no body and empties the pair in the env file', async () => {
      const created = await createCredential('production')

      const response = await del(created.id)

      expect(response.status).toBe(204)
      expect(await response.text()).toBe('')
      expect(envFile()).toContain('S3_PROTOCOL_ACCESS_KEY_ID=""')
      expect(envFile()).toContain('S3_PROTOCOL_ACCESS_KEY_SECRET=""')
    })

    it('answers 404 for an id that is not the live key', async () => {
      await createCredential('production')

      const response = await del('00000000-0000-4000-8000-000000000000')

      expect(response.status).toBe(404)
      expect((await response.json()).error.message).toContain(
        '00000000-0000-4000-8000-000000000000'
      )
    })

    it('answers 404 when there is nothing to revoke', async () => {
      const response = await del('env')

      expect(response.status).toBe(404)
    })

    it('answers 400 when no id reaches the route', async () => {
      const response = await call('DELETE', { ref: 'default' })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toContain('id')
    })
  })
})
