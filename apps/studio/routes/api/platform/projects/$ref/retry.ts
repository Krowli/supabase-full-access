import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { handleRetryProject } from '@/lib/api/self-hosted/project-lifecycle'

/**
 * Fork: re-runs provisioning of a project whose setup failed, from the dashboard's failed screen
 * (deploy/platform/SPEC.md M6). `createApiHandlers` has already answered 404 for a ref the registry
 * does not hold.
 */
export const Route = createFileRoute('/api/platform/projects/$ref/retry')({
  server: {
    handlers: createApiHandlers({
      POST: () => handleRetryProject(),
    }),
  },
})
