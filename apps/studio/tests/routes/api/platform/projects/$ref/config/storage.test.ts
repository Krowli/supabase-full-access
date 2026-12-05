import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { readJsonState } from '@/lib/api/self-hosted/auth-config/state'
import { Route } from '@/routes/api/platform/projects/$ref/config/storage'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', () => ({
  IS_PLATFORM: false,
  API_URL: 'https://api.example.com',
}))

const call = (method: string, body?: unknown) =>
  callRoute(
    Route,
    new Request('http://localhost/api/platform/projects/default/config/storage', {
      method,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    }),
    { ref: 'default' }
  )

describe('/api/platform/projects/$ref/config/storage', () => {
  let stateDir: string
  let configDir: string
  let warnSpy: MockInstance<(...args: unknown[]) => void>

  const envFile = () => readFileSync(join(configDir, 'storage.env'), 'utf8')

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stateDir = mkdtempSync(join(tmpdir(), 'studio-storage-handler-state-'))
    configDir = mkdtempSync(join(tmpdir(), 'studio-storage-handler-env-'))
    vi.unstubAllEnvs()
    vi.stubEnv('STUDIO_AUTH_STATE_DIR', stateDir)
    vi.stubEnv('STORAGE_CONFIG_DIR', configDir)
    vi.stubEnv('UPLOAD_FILE_SIZE_LIMIT', undefined)
    vi.stubEnv('ENABLE_IMAGE_TRANSFORMATION', undefined)
    vi.stubEnv('S3_PROTOCOL_ENABLED', undefined)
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
    it.each(['POST', 'DELETE', 'PUT'] as const)('should return 405 for %s', async (method) => {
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
    it('answers with the storage config the container environment is running', async () => {
      vi.stubEnv('UPLOAD_FILE_SIZE_LIMIT', '104857600')
      vi.stubEnv('ENABLE_IMAGE_TRANSFORMATION', 'true')

      const response = await call('GET')

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        capabilities: { iceberg_catalog: false, list_v2: false, object_versioning: false },
        external: { upstreamTarget: 'main' },
        features: {
          icebergCatalog: { enabled: false, maxCatalogs: 0, maxNamespaces: 0, maxTables: 0 },
          imageTransformation: { enabled: true },
          purgeCache: { enabled: false },
          s3Protocol: { enabled: true },
          vectorBuckets: { enabled: false, maxBuckets: 0, maxIndexes: 0 },
        },
        fileSizeLimit: 104857600,
        migrationVersion: null,
      })
    })

    it('writes nothing', async () => {
      await call('GET')

      expect(await readJsonState('storage-config.json', stateDir)).toEqual({})
      expect(() => envFile()).toThrow()
    })
  })

  describe('PATCH', () => {
    it('answers 200 with the new config and renders the env file', async () => {
      const response = await call('PATCH', {
        fileSizeLimit: 104857600,
        features: { imageTransformation: { enabled: true }, s3Protocol: { enabled: false } },
      })

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        fileSizeLimit: 104857600,
        features: { imageTransformation: { enabled: true }, s3Protocol: { enabled: false } },
      })
      expect(envFile()).toContain('UPLOAD_FILE_SIZE_LIMIT="104857600"')
      expect(envFile()).toContain('S3_PROTOCOL_ENABLED="false"')
    })

    it('answers 400 for a limit storage should not be given', async () => {
      const response = await call('PATCH', { fileSizeLimit: 0 })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toContain('fileSizeLimit')
      expect(() => envFile()).toThrow()
    })

    it('answers 400 for a key that is not a storage setting', async () => {
      const response = await call('PATCH', { tenantId: 'other' })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toContain('tenantId')
    })

    it('answers 400 for a body that is not an object', async () => {
      const response = await call('PATCH', [])

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toContain('object')
    })
  })
})
