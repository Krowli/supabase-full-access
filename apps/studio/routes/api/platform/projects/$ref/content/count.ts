import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { countNotebooks } from '@/lib/api/self-hosted/notebooks'
import { getSnippets } from '@/lib/api/snippets.utils'

export const Route = createFileRoute('/api/platform/projects/$ref/content/count')({
  server: {
    handlers: createApiHandlers({
      GET: async ({ request }) => {
        const searchParams = new URL(request.url).searchParams
        const name = searchParams.get('name') ?? undefined

        try {
          // Fork: notebooks are all shared with the project, none private — the shape Explorer reads.
          if (searchParams.get('type') === 'notebook') {
            const count = await countNotebooks(name)
            if (name) return Response.json({ count })
            return Response.json({ shared: count, favorites: 0, private: 0 })
          }

          const { snippets } = await getSnippets({ searchTerm: name, includeContent: false })
          if (name) {
            return Response.json({ count: snippets.length })
          }
          return Response.json({
            shared: snippets.filter((s) => s.visibility === 'project').length,
            favorites: snippets.filter((s) => s.favorite).length,
            private: snippets.filter((s) => s.visibility === 'user').length,
          })
        } catch (error) {
          console.error('Error fetching snippets:', error)
          const message = error instanceof Error ? error.message : undefined
          return Response.json({ message: message ?? 'Failed to get count' }, { status: 500 })
        }
      },
    }),
  },
})
