import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { handleProjectBackups } from '@/lib/api/self-hosted/project-backups'

/**
 * Fork: the project's backups (GET) and "Back up now" (POST), from the platform's backup service
 * (deploy/platform/SPEC.md §19). `createApiHandlers` has already answered 404 for a ref the
 * registry does not hold.
 */
export const Route = createFileRoute('/api/platform/projects/$ref/backups/')({
  server: {
    handlers: createApiHandlers({
      GET: () => handleProjectBackups({ action: 'view' }),
      POST: () => handleProjectBackups({ action: 'run' }),
    }),
  },
})
