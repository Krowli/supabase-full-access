import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { ServiceConfigValidationError } from '@/lib/api/self-hosted/service-config/errors'
import {
  getPostgrestConfig,
  updatePostgrestConfig,
} from '@/lib/api/self-hosted/service-config/postgrest'

// Fork: the Data API settings are the `pgrst.*` role settings in the project's database, read and
// written by `service-config/postgrest.ts`, instead of upstream's read-only answer from the
// container environment.
export const Route = createFileRoute('/api/platform/projects/$ref/config/postgrest')({
  server: {
    handlers: createApiHandlers({
      GET: async () => Response.json(await getPostgrestConfig()),
      PATCH: async ({ request }) => {
        const body = await parseJsonBody(request)

        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          return Response.json(
            { error: { message: 'Body must be an object of Data API settings' } },
            { status: 400 }
          )
        }

        try {
          return Response.json(await updatePostgrestConfig(body))
        } catch (error) {
          // Anything else is a failure to write, which the wrapper turns into a 500.
          if (error instanceof ServiceConfigValidationError) {
            return Response.json({ error: { message: error.message } }, { status: 400 })
          }
          throw error
        }
      },
    }),
  },
})
