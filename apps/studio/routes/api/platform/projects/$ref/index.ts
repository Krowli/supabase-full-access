import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { applyProjectDetail } from '@/lib/api/self-hosted/multi-project'
import { isMultiProject } from '@/lib/api/self-hosted/project-context'
import { handleDeleteProject } from '@/lib/api/self-hosted/project-lifecycle'
import { DEFAULT_PROJECT, PROJECT_REST_URL } from '@/lib/constants/api'

export const Route = createFileRoute('/api/platform/projects/$ref/')({
  server: {
    handlers: createApiHandlers({
      // Platform specific endpoint
      GET: () => {
        const response = { ...DEFAULT_PROJECT, connectionString: '', restUrl: PROJECT_REST_URL }
        if (isMultiProject()) applyProjectDetail(response) // Fork: per-project detail
        return Response.json(response)
      },
      // Fork: delete through the control plane (deploy/platform/SPEC.md M6). A single-project
      // Studio still refuses it.
      DELETE: ({ request }) => {
        if (!isMultiProject()) {
          return Response.json(
            { data: null, error: { message: `Method ${request.method} Not Allowed` } },
            { status: 405, headers: { Allow: 'GET' } }
          )
        }
        return handleDeleteProject()
      },
    }),
  },
})
