import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { currentProjectStatus } from '@/lib/api/self-hosted/project-context'

/**
 * Fork: the project's status, which the building screen polls until it reads `ACTIVE_HEALTHY`
 * (deploy/platform/SPEC.md §2.1). `createApiHandlers` has already answered 404 for a ref the
 * registry does not hold.
 */
export const Route = createFileRoute('/api/platform/projects/$ref/status')({
  server: {
    handlers: createApiHandlers({
      GET: () => Response.json({ status: currentProjectStatus() }),
    }),
  },
})
