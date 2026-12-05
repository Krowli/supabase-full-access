import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import {
  ServiceConfigNotFoundError,
  ServiceConfigValidationError,
} from '@/lib/api/self-hosted/service-config/errors'
import { deleteCredential } from '@/lib/api/self-hosted/service-config/storage'

export const Route = createFileRoute('/api/platform/storage/$ref/credentials/$id')({
  server: {
    handlers: createApiHandlers({
      DELETE: async ({ params }) => {
        const credentialId = params.id

        if (!credentialId) {
          return Response.json(
            { error: { message: 'An access key id is required' } },
            { status: 400 }
          )
        }

        try {
          await deleteCredential(credentialId)
          // The platform answers a revoke with 204 and no body.
          return new Response(null, { status: 204 })
        } catch (error) {
          if (error instanceof ServiceConfigNotFoundError) {
            return Response.json({ error: { message: error.message } }, { status: 404 })
          }
          if (error instanceof ServiceConfigValidationError) {
            return Response.json({ error: { message: error.message } }, { status: 400 })
          }
          throw error
        }
      },
    }),
  },
})
