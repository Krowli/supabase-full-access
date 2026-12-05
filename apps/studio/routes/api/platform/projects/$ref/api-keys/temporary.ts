import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { projectEnv } from '@/lib/api/self-hosted/project-context'

export const Route = createFileRoute('/api/platform/projects/$ref/api-keys/temporary')({
  server: {
    handlers: createApiHandlers({
      POST: () => Response.json({ api_key: projectEnv('SUPABASE_SERVICE_KEY') ?? '' }),
    }),
  },
})
