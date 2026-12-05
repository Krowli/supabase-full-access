import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import {
  ServiceConfigValidationError,
  ServiceUnavailableError,
} from '@/lib/api/self-hosted/service-config/errors'
import {
  getRealtimeConfig,
  updateRealtimeConfig,
} from '@/lib/api/self-hosted/service-config/realtime'

export const Route = createFileRoute('/api/platform/projects/$ref/config/realtime')({
  server: {
    handlers: createApiHandlers({
      GET: async () => {
        try {
          return Response.json(await getRealtimeConfig())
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
            { error: { message: 'Body must be an object of Realtime settings' } },
            { status: 400 }
          )
        }

        try {
          await updateRealtimeConfig(body)
          // The platform answers a Realtime config PATCH with 204 and no body, and the settings page
          // refetches rather than reading the response. Answering with one would be a contract the
          // generated client does not expect.
          return new Response(null, { status: 204 })
        } catch (error) {
          if (error instanceof ServiceConfigValidationError) {
            return Response.json({ error: { message: error.message } }, { status: 400 })
          }
          // Realtime could not be reached or refused the changeset. Not the client's fault, and not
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
