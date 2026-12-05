import type { components } from 'api-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Route } from '@/routes/api/platform/auth/$ref/validate/spam'
import { mswServer } from '@/tests/lib/msw'
import { callRoute } from '@/tests/lib/server-route'

vi.mock('@/lib/constants', () => ({
  IS_PLATFORM: false,
  API_URL: 'https://api.example.com',
}))

function request(method: string, body?: unknown) {
  return callRoute(
    Route,
    new Request('http://localhost/api/platform/auth/default/validate/spam', {
      method,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    }),
    { ref: 'default' }
  )
}

describe('/api/platform/auth/$ref/validate/spam', () => {
  beforeEach(() => {
    // The handler does not hit the network; disable MSW so unrelated unhandled-request errors don't fire.
    mswServer.close()
  })

  describe('Method handling', () => {
    it.each(['GET', 'PATCH', 'DELETE'] as const)('should return 405 for %s', async (method) => {
      const response = await request(method)

      expect(response.status).toBe(405)
      expect(await response.json()).toEqual({
        data: null,
        error: { message: `Method ${method} Not Allowed` },
      })
      expect(response.headers.get('Allow')).toBe('POST')
    })
  })

  describe('POST', () => {
    it('finds no spam, because self-hosted has nothing to score with', async () => {
      const body: components['schemas']['ValidateSpamBody'] = {
        subject: 'Confirm your signup',
        content: '<h1>Click here {{ .ConfirmationURL }}</h1>',
      }

      const response = await request('POST', body)

      expect(response.status).toBe(200)
      // The editor blocks a save on any rule scoring above zero, so an empty list is what lets a
      // template be saved at all.
      expect(await response.json()).toEqual({ rules: [] })
    })

    it('refuses a body with no subject', async () => {
      const response = await request('POST', { content: '<h1>hello</h1>' })

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toBe('subject and content must both be strings')
    })

    it('refuses a body that is not an object', async () => {
      const response = await request('POST', [])

      expect(response.status).toBe(400)
      expect((await response.json()).error.message).toBe(
        'Body must be an object with a subject and content'
      )
    })
  })
})
