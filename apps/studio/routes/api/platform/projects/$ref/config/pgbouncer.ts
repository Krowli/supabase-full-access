import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import {
  ServiceConfigValidationError,
  ServiceUnavailableError,
} from '@/lib/api/self-hosted/service-config/errors'
import { getPoolerConfig, updatePoolerConfig } from '@/lib/api/self-hosted/service-config/supavisor'

export const Route = createFileRoute('/api/platform/projects/$ref/config/pgbouncer')({
  server: {
    handlers: createApiHandlers({
      GET: async () => {
        try {
          return Response.json(await getPoolerConfig())
        } catch (error) {
          if (error instanceof ServiceUnavailableError) {
            return Response.json({ error: { message: error.message } }, { status: 502 })
          }
          throw error
        }
      },
      PATCH: async ({ request }) => {
        const body = await parseJsonBody(request)

        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          return Response.json(
            { error: { message: 'Body must be an object of connection pooling settings' } },
            { status: 400 }
          )
        }

        try {
          return Response.json(await updatePoolerConfig(body))
        } catch (error) {
          if (error instanceof ServiceConfigValidationError) {
            return Response.json({ error: { message: error.message } }, { status: 400 })
          }
          // The pooler could not be reached or refused the changeset. Not the client's fault, and not
          // something a retry against Studio would fix, so it is reported as the bad gateway it is.
          if (error instanceof ServiceUnavailableError) {
            return Response.json({ error: { message: error.message } }, { status: 502 })
          }
          // Anything else is a failure to write, which the wrapper turns into a 500.
          throw error
        }
      },
    }),
  },
})
