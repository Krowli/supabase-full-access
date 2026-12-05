import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { Route } from '@/routes/api/platform/storage/$ref/credentials/index'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', () => ({
  IS_PLATFORM: false,
  API_URL: 'https://api.example.com',
}))

const call = (method: string, body?: unknown) =>
  callRoute(
    Route,
    new Request('http://localhost/api/platform/storage/default/credentials', {
      method,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    }),
    { ref: 'default' }
  )

describe('/api/platform/storage/$ref/credentials', () => {
  let stateDir: string
  let configDir: string
  let warnSpy: MockInstance<(...args: unknown[]) => void>

  const envFile = () => readFileSync(join(configDir, 'storage.env'), 'utf8')

  const post = (body: object) => call('POST', body)

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stateDir = mkdtempSync(join(tmpdir(), 'studio-s3-keys-state-'))
    configDir = mkdtempSync(join(tmpdir(), 'studio-s3-keys-env-'))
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
    it.each(['PATCH', 'DELETE', 'PUT'] as const)('should return 405 for %s', async (method) => {
      const response = await call(method)

      expect(response.status).toBe(405)
      expect(await response.json()).toEqual({
        data: null,
        error: { message: `Method ${method} Not Allowed` },
      })
      expect(response.headers.get('Allow')).toBe('GET, POST')
    })
  })

  describe('GET', () => {
    it('answers with an empty list when no key has been issued', async () => {
      const response = await call('GET')

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ data: [] })
    })

    it('answers with the key pair from the container environment, and not its secret', async () => {
      vi.stubEnv('S3_PROTOCOL_ACCESS_KEY_ID', 'SBFROMCOMPOSE12345AB')
      vi.stubEnv('S3_PROTOCOL_ACCESS_KEY_SECRET', 'compose-secret')

      const response = await call('GET')

      expect(response.status).toBe(200)
      const body = await response.text()
      expect(JSON.parse(body).data[0]).toMatchObject({
        id: 'env',
        description: 'From container environment',
        access_key: 'SBFROMCOMPOSE12345AB',
      })
      expect(body).not.toContain('compose-secret')
    })
  })

  describe('POST', () => {
    it('answers 200 with the pair, once, and writes it into the env file', async () => {
      const response = await post({ description: 'production' })

      expect(response.status).toBe(200)
      const created = await response.json()
      expect(created.access_key).toMatch(/^SB[A-Z0-9]{18}$/)
      expect(created.secret_key).toMatch(/^[A-Za-z0-9_-]{40}$/)
      expect(created.description).toBe('production')
      expect(envFile()).toContain(`S3_PROTOCOL_ACCESS_KEY_ID="${created.access_key}"`)
      expect(envFile()).toContain(`S3_PROTOCOL_ACCESS_KEY_SECRET="${created.secret_key}"`)
    })

    it('answers 400 on the second key, because storage holds one', async () => {
      await post({ description: 'production' })

      const response = await post({ description: 'staging' })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toBe(
        'Self-hosted storage supports a single S3 access key; revoke the existing one first'
      )
    })

    it('answers 400 for a description that is not a non-empty string', async () => {
      const response = await post({ description: '' })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toContain('description')
    })

    it('answers 400 for a body that is not an object', async () => {
      const response = await post([])

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toContain('object')
    })
  })
})
