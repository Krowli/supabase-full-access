import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { projectEnv } from '@/lib/api/self-hosted/project-context'

export const Route = createFileRoute('/api/platform/projects/$ref/api/graphql')({
  server: {
    handlers: createApiHandlers({
      POST: async ({ request }) => {
        const authorizationHeader = request.headers.get('x-graphql-authorization')
        const body = await parseJsonBody(request)

        const response = await fetch(`${projectEnv('SUPABASE_URL')}/graphql/v1`, {
          method: 'POST',
          headers: {
            apikey: projectEnv('SUPABASE_SERVICE_KEY')!,
            Authorization: authorizationHeader ?? `Bearer ${projectEnv('SUPABASE_ANON_KEY')}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        })
        if (response.ok) {
          const data = await response.json()

          return Response.json(data)
        }

        const errorBody = await response.json().catch(() => null)
        return Response.json(
          errorBody && typeof errorBody === 'object'
            ? errorBody
            : { error: { message: response.statusText || 'Internal Server Error' } },
          { status: response.status || 500 }
        )
      },
    }),
  },
})
