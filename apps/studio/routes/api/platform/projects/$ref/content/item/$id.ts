import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { getNotebook } from '@/lib/api/self-hosted/notebooks'
import { getSnippet } from '@/lib/api/snippets.utils'

export const Route = createFileRoute('/api/platform/projects/$ref/content/item/$id')({
  server: {
    handlers: createApiHandlers({
      GET: async ({ params }) => {
        try {
          // Fork: Explorer's notebooks are kept apart from the `.sql` snippets
          // (lib/api/self-hosted/notebooks.ts).
          const notebook = await getNotebook(params.id)
          if (notebook) return Response.json(notebook)

          const snippet = await getSnippet(params.id)

          return Response.json(snippet)
        } catch (error) {
          if (error instanceof Error && error.message.includes('not found')) {
            return Response.json({ message: 'Content not found.' }, { status: 404 })
          }
          return Response.json(
            { data: null, error: { message: 'Internal Server Error' } },
            { status: 500 }
          )
        }
      },
    }),
  },
})
