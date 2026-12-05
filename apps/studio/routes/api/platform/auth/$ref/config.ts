import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import {
  AuthConfigValidationError,
  getAuthConfig,
  updateAuthConfig,
} from '@/lib/api/self-hosted/auth-config'

export const Route = createFileRoute('/api/platform/auth/$ref/config')({
  server: {
    handlers: createApiHandlers({
      GET: async () => Response.json(await getAuthConfig()),
      PATCH: async ({ request }) => {
        const body = await parseJsonBody(request)

        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          return Response.json(
            { error: { message: 'Body must be an object of auth settings' } },
            { status: 400 }
          )
        }

        try {
          return Response.json(await updateAuthConfig(body as Record<string, unknown>))
        } catch (error) {
          // Anything else is a failure to write, which the wrapper turns into a 500.
          if (error instanceof AuthConfigValidationError) {
            return Response.json({ error: { message: error.message } }, { status: 400 })
          }
          throw error
        }
      },
    }),
  },
})
