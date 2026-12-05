import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { handleProjectBackups } from '@/lib/api/self-hosted/project-backups'

/**
 * Fork: restores one backup into a new project next to this one (deploy/platform/SPEC.md §19),
 * or the database as it was at a moment (§22). Body: `{ snapshot_id, name }` or
 * `{ target_time, name }`. This project is never written to.
 */
export const Route = createFileRoute('/api/platform/projects/$ref/backups/restore')({
  server: {
    handlers: createApiHandlers({
      POST: async ({ request }) => {
        const body = (await parseJsonBody<Record<string, unknown> | null>(request)) ?? {}
        return handleProjectBackups({ action: 'restore', body })
      },
    }),
  },
})
