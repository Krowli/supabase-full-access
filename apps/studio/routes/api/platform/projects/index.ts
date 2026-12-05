import { createFileRoute } from '@tanstack/react-router'

import { getSearchParamsRecord, parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { isMultiProject } from '@/lib/api/self-hosted/project-context'
import { handleCreateProject } from '@/lib/api/self-hosted/project-lifecycle'
import { listProjectsResponse, platformProjects } from '@/lib/api/self-hosted/project-list'
import { DEFAULT_PROJECT } from '@/lib/constants/api'

export const Route = createFileRoute('/api/platform/projects/')({
  server: {
    handlers: createApiHandlers({
      GET: async ({ request }) => {
        // Fork: every registry project, paged for `Version: 2` callers (deploy/platform/SPEC.md M2)
        if (request.headers.get('version') === '2') {
          const query = getSearchParamsRecord(new URL(request.url).searchParams)
          return Response.json(await listProjectsResponse(query))
        }
        if (isMultiProject()) return Response.json(await platformProjects())
        // Platform specific endpoint
        return Response.json([DEFAULT_PROJECT])
      },
      // Fork: create through the control plane (deploy/platform/SPEC.md M6). A single-project
      // Studio still refuses it.
      POST: async ({ request }) => {
        if (!isMultiProject()) {
          return Response.json(
            { data: null, error: { message: `Method ${request.method} Not Allowed` } },
            { status: 405, headers: { Allow: 'GET' } }
          )
        }
        return handleCreateProject(await parseJsonBody<{ name?: unknown } | null>(request))
      },
    }),
  },
})
