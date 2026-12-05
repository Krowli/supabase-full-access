import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { AuthConfigValidationError, updateAuthConfig } from '@/lib/api/self-hosted/auth-config'

export const Route = createFileRoute('/api/platform/auth/$ref/config/hooks')({
  server: {
    handlers: createApiHandlers({
      /**
       * The hooks half of the auth config. The body is
       * `components['schemas']['UpdateGoTrueConfigHooksBody']`, every property of which is a
       * `HOOK_` key; anything else belongs to the config route and is refused here rather than
       * quietly written, because this route is the one the UI reaches for when it saves a single
       * hook.
       */
      PATCH: async ({ request }) => {
        const body = await parseJsonBody(request)

        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          return Response.json(
            { error: { message: 'Body must be an object of hook settings' } },
            { status: 400 }
          )
        }

        const patch = body as Record<string, unknown>
        const foreign = Object.keys(patch).filter((key) => !key.startsWith('HOOK_'))

        if (foreign.length > 0) {
          return Response.json(
            { error: { message: `Not an auth hook setting: ${foreign.join(', ')}` } },
            { status: 400 }
          )
        }

        try {
          return Response.json(await updateAuthConfig(patch))
        } catch (error) {
          if (error instanceof AuthConfigValidationError) {
            return Response.json({ error: { message: error.message } }, { status: 400 })
          }
          throw error
        }
      },
    }),
  },
})
