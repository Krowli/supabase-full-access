import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { ServiceUnavailableError } from '@/lib/api/self-hosted/service-config/errors'
import { getSupavisorConfig } from '@/lib/api/self-hosted/service-config/supavisor'

export const Route = createFileRoute('/api/platform/projects/$ref/config/supavisor')({
  server: {
    handlers: createApiHandlers({
      GET: async () => {
        try {
          return Response.json(await getSupavisorConfig())
        } catch (error) {
          if (error instanceof ServiceUnavailableError) {
            return Response.json({ error: { message: error.message } }, { status: 502 })
          }
          throw error
        }
      },
    }),
  },
})
