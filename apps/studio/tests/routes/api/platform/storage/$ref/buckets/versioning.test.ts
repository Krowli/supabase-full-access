import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Route as BucketRoute } from '@/routes/api/platform/storage/$ref/buckets/$id/index'
import { Route as LifecycleRoute } from '@/routes/api/platform/storage/$ref/buckets/$id/lifecycle'
import { Route as MoveRoute } from '@/routes/api/platform/storage/$ref/buckets/$id/objects/move'
import { Route as PublicUrlRoute } from '@/routes/api/platform/storage/$ref/buckets/$id/objects/public-url'
import { Route as SignRoute } from '@/routes/api/platform/storage/$ref/buckets/$id/objects/sign'
import { Route as BucketsRoute } from '@/routes/api/platform/storage/$ref/buckets/index'
import { mswServer } from '@/tests/lib/msw'
import { callRoute } from '@/tests/lib/server-route'

/**
 * Fork: object versioning self-hosted (FORK.md). The routes pass the versioning fields through to
 * storage-api and map the lifecycle policy between the platform's snake_case and storage-js.
 */

const SUPABASE_URL = 'http://supabase.test'
const STORAGE_API = `${SUPABASE_URL}/storage/v1`
const PARAMS = { ref: 'default', id: 'docs' }

const studioRequest = (path: string, method: string, body?: unknown) =>
  new Request(`http://localhost/api/platform/storage/default/buckets${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })

/** Answers one storage-api endpoint and records the JSON bodies it receives. */
const storageApi = (
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  response: () => Response
) => {
  const bodies: unknown[] = []
  mswServer.use(
    http[method](`${STORAGE_API}${path}`, async ({ request }) => {
      const text = await request.text()
      bodies.push(text ? JSON.parse(text) : undefined)
      return response()
    })
  )
  return bodies
}

/** storage-api answers HTTP 400 and puts the real status in the body. */
const storageError = (statusCode: string, error: string, message: string) =>
  HttpResponse.json({ statusCode, error, message }, { status: 400 })

describe('object versioning, self-hosted storage routes', () => {
  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', SUPABASE_URL)
    vi.stubEnv('SUPABASE_SERVICE_KEY', 'test-service-role-key')
    vi.stubEnv('SUPABASE_PUBLIC_URL', 'https://studio.example.com')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe('POST /buckets', () => {
    it('passes ENABLED on to storage-api', async () => {
      const bodies = storageApi('post', '/bucket', () => HttpResponse.json({ name: 'docs' }))

      const response = await callRoute(
        BucketsRoute,
        studioRequest('', 'POST', { id: 'docs', public: false, versioning_status: 'ENABLED' }),
        { ref: 'default' }
      )

      expect(response.status).toBe(200)
      expect(bodies[0]).toMatchObject({ id: 'docs', versioning_status: 'ENABLED' })
    })

    it('leaves DISABLED out, so a create works on a storage-api without versioning', async () => {
      const bodies = storageApi('post', '/bucket', () => HttpResponse.json({ name: 'docs' }))

      await callRoute(
        BucketsRoute,
        studioRequest('', 'POST', { id: 'docs', public: false, versioning_status: 'DISABLED' }),
        { ref: 'default' }
      )

      expect(bodies[0]).not.toHaveProperty('versioning_status')
    })
  })

  describe('PATCH /buckets/:id', () => {
    it('passes a status change on', async () => {
      const bodies = storageApi('put', '/bucket/docs', () => HttpResponse.json({ message: 'ok' }))

      await callRoute(
        BucketRoute,
        studioRequest('/docs', 'PATCH', { public: false, versioning_status: 'SUSPENDED' }),
        PARAMS
      )

      expect(bodies[0]).toMatchObject({ versioning_status: 'SUSPENDED' })
    })

    it('sends no status when the body has none', async () => {
      const bodies = storageApi('put', '/bucket/docs', () => HttpResponse.json({ message: 'ok' }))

      await callRoute(BucketRoute, studioRequest('/docs', 'PATCH', { public: true }), PARAMS)

      expect(bodies[0]).not.toHaveProperty('versioning_status')
    })
  })

  describe('objects', () => {
    it('restores a version through move with sourceVersionId', async () => {
      const bodies = storageApi('post', '/object/move', () =>
        HttpResponse.json({ message: 'Successfully moved' })
      )

      const response = await callRoute(
        MoveRoute,
        studioRequest('/docs/objects/move', 'POST', {
          from: 'a.txt',
          to: 'a.txt',
          sourceVersionId: 'v1',
        }),
        PARAMS
      )

      expect(response.status).toBe(200)
      expect(bodies[0]).toEqual({
        bucketId: 'docs',
        sourceKey: 'a.txt',
        destinationKey: 'a.txt',
        sourceVersionId: 'v1',
      })
    })

    it('moves as before without a version', async () => {
      const bodies = storageApi('post', '/object/move', () =>
        HttpResponse.json({ message: 'Successfully moved' })
      )

      await callRoute(
        MoveRoute,
        studioRequest('/docs/objects/move', 'POST', { from: 'a.txt', to: 'b.txt' }),
        PARAMS
      )

      expect(bodies[0]).toEqual({ bucketId: 'docs', sourceKey: 'a.txt', destinationKey: 'b.txt' })
    })

    it('signs a version, and only passes its id on', async () => {
      const bodies = storageApi('post', '/object/sign/docs/a.txt', () =>
        HttpResponse.json({ signedURL: '/object/sign/docs/a.txt?token=t' })
      )

      const response = await callRoute(
        SignRoute,
        studioRequest('/docs/objects/sign', 'POST', {
          path: 'a.txt',
          expiresIn: 60,
          options: { versionId: 'v1', transform: { width: 10 } },
        }),
        PARAMS
      )

      expect(bodies[0]).toEqual({ expiresIn: 60, versionId: 'v1' })
      expect((await response.json()).signedUrl).toBe(
        'https://studio.example.com/storage/v1/object/sign/docs/a.txt?token=t'
      )
    })

    it('gives the public URL of a version', async () => {
      const response = await callRoute(
        PublicUrlRoute,
        studioRequest('/docs/objects/public-url', 'POST', {
          path: 'a.txt',
          options: { versionId: 'v1' },
        }),
        PARAMS
      )

      expect((await response.json()).publicUrl).toBe(
        'https://studio.example.com/storage/v1/object/public/docs/a.txt?versionId=v1'
      )
    })
  })

  describe('/buckets/:id/lifecycle', () => {
    const camel = {
      rules: [
        {
          id: 'rule-1',
          status: 'Enabled',
          filter: {},
          noncurrentVersionExpiration: { noncurrentDays: 30, newerNoncurrentVersions: 2 },
        },
      ],
    }
    const snake = {
      rules: [
        {
          id: 'rule-1',
          status: 'Enabled',
          filter: {},
          noncurrent_version_expiration: { noncurrent_days: 30, newer_noncurrent_versions: 2 },
        },
      ],
    }
    const lifecycleRequest = (method: string, body?: unknown) =>
      studioRequest('/docs/lifecycle', method, body)

    it('answers the policy in the platform shape', async () => {
      storageApi('get', '/bucket/docs/lifecycle', () => HttpResponse.json(camel))

      const response = await callRoute(LifecycleRoute, lifecycleRequest('GET'), PARAMS)

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual(snake)
    })

    it('answers 404 when the bucket has no policy, which the client reads as none', async () => {
      storageApi('get', '/bucket/docs/lifecycle', () =>
        storageError(
          '404',
          'NoSuchLifecycleConfiguration',
          'The lifecycle configuration does not exist'
        )
      )

      const response = await callRoute(LifecycleRoute, lifecycleRequest('GET'), PARAMS)

      expect(response.status).toBe(404)
    })

    it('maps a PUT to storage-js and back', async () => {
      const bodies = storageApi('put', '/bucket/docs/lifecycle', () => HttpResponse.json(camel))

      const response = await callRoute(
        LifecycleRoute,
        lifecycleRequest('PUT', {
          rules: [
            {
              status: 'Enabled',
              filter: {},
              noncurrent_version_expiration: { noncurrent_days: 30, newer_noncurrent_versions: 2 },
            },
          ],
        }),
        PARAMS
      )

      expect(bodies[0]).toEqual({
        rules: [
          {
            status: 'Enabled',
            filter: {},
            noncurrentVersionExpiration: { noncurrentDays: 30, newerNoncurrentVersions: 2 },
          },
        ],
      })
      expect(await response.json()).toEqual(snake)
    })

    it('passes FeatureNotEnabled on as 409', async () => {
      storageApi('put', '/bucket/docs/lifecycle', () =>
        storageError('409', 'FeatureNotEnabled', 'Feature not enabled')
      )

      const response = await callRoute(
        LifecycleRoute,
        lifecycleRequest('PUT', { rules: snake.rules }),
        PARAMS
      )

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: { message: 'Feature not enabled' } })
    })

    it('refuses a body without rules', async () => {
      const bodies = storageApi('put', '/bucket/docs/lifecycle', () => HttpResponse.json(camel))

      const response = await callRoute(LifecycleRoute, lifecycleRequest('PUT', {}), PARAMS)

      expect(response.status).toBe(400)
      expect(bodies).toHaveLength(0)
    })

    it('deletes the policy', async () => {
      const bodies = storageApi('delete', '/bucket/docs/lifecycle', () =>
        HttpResponse.json({ message: 'Successfully deleted' })
      )

      const response = await callRoute(LifecycleRoute, lifecycleRequest('DELETE'), PARAMS)

      expect(response.status).toBe(200)
      expect(bodies).toHaveLength(1)
    })

    it('answers 405 for other methods', async () => {
      const response = await callRoute(LifecycleRoute, lifecycleRequest('POST', {}), PARAMS)

      expect(response.status).toBe(405)
    })
  })
})
