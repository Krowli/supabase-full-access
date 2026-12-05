import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { ServiceConfigValidationError } from '@/lib/api/self-hosted/service-config/errors'
import { getStorageConfig, updateStorageConfig } from '@/lib/api/self-hosted/service-config/storage'

export const Route = createFileRoute('/api/platform/projects/$ref/config/storage')({
  server: {
    handlers: createApiHandlers({
      GET: async () => Response.json(await getStorageConfig()),
      PATCH: async ({ request }) => {
        const body = await parseJsonBody(request)

        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          return Response.json(
            { error: { message: 'Body must be an object of storage settings' } },
            { status: 400 }
          )
        }

        try {
          // The platform answers this PATCH with the config as it now stands, and the mutation returns it.
          return Response.json(await updateStorageConfig(body as Record<string, unknown>))
        } catch (error) {
          if (error instanceof ServiceConfigValidationError) {
            return Response.json({ error: { message: error.message } }, { status: 400 })
          }
          // Anything else is a failure to write the state or the env file, which the wrapper turns into
          // a 500. There is no service to reach here — storage only reads the file at its next start.
          throw error
        }
      },
    }),
  },
})
