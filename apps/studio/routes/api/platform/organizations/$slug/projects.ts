import { createFileRoute } from '@tanstack/react-router'

import { getSearchParamsRecord } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { DEFAULT_ORG_SLUG, organizationProjectsResponse } from '@/lib/api/self-hosted/project-list'

/**
 * Fork: the organization's projects, which the header's project switcher lists
 * (deploy/platform/SPEC.md §2.1). Self-hosted has one organization, and every project in the
 * registry belongs to it.
 */
export const Route = createFileRoute('/api/platform/organizations/$slug/projects')({
  server: {
    handlers: createApiHandlers({
      GET: async ({ request, params }) => {
        const { slug } = params
        if (slug !== DEFAULT_ORG_SLUG) {
          return Response.json(
            { error: { message: `Organization ${slug} not found` } },
            { status: 404 }
          )
        }
        const query = getSearchParamsRecord(new URL(request.url).searchParams)
        return Response.json(await organizationProjectsResponse(query))
      },
    }),
  },
})
