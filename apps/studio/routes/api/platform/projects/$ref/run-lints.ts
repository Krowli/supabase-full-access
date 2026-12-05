import { createFileRoute } from '@tanstack/react-router'

import { constructHeaders } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { getLints } from '@/lib/api/self-hosted/lints'
import { getExposedSchemas } from '@/lib/api/self-hosted/service-config/postgrest'

export const Route = createFileRoute('/api/platform/projects/$ref/run-lints')({
  server: {
    handlers: createApiHandlers({
      GET: async ({ request }) => {
        const { data, error } = await getLints({
          headers: constructHeaders(Object.fromEntries(request.headers)),
          // Fork: the schemas the Data API exposes now, not the ones it started with
          exposedSchemas: await getExposedSchemas(),
        })

        if (error) {
          return Response.json(error, { status: 400 })
        }
        return Response.json(data)
      },
    }),
  },
})
