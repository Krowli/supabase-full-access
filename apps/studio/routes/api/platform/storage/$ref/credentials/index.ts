import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { ServiceConfigValidationError } from '@/lib/api/self-hosted/service-config/errors'
import { createCredential, listCredentials } from '@/lib/api/self-hosted/service-config/storage'

export const Route = createFileRoute('/api/platform/storage/$ref/credentials/')({
  server: {
    handlers: createApiHandlers({
      GET: async () => Response.json(await listCredentials()),
      POST: async ({ request }) => {
        const body = await parseJsonBody(request)

        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          return Response.json(
            { error: { message: 'Body must be an object with a description' } },
            { status: 400 }
          )
        }

        try {
          const { description } = body as { description?: unknown }
          return Response.json(await createCredential(description))
        } catch (error) {
          if (error instanceof ServiceConfigValidationError) {
            return Response.json({ error: { message: error.message } }, { status: 400 })
          }
          throw error
        }
      },
    }),
  },
})
