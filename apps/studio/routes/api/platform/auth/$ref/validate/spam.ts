import { createFileRoute } from '@tanstack/react-router'
import type { components } from 'api-types'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'

type ValidateSpamBody = components['schemas']['ValidateSpamBody']
type ValidateSpamResponse = components['schemas']['ValidateSpamResponse_Output']

export const Route = createFileRoute('/api/platform/auth/$ref/validate/spam')({
  server: {
    handlers: createApiHandlers({
      /**
       * Scores an email template for spam, which self-hosted nothing can do: the platform runs the
       * subject and body through SpamAssassin, and there is no SpamAssassin here.
       *
       * An empty rule list is the right answer rather than a 404 or a 501, because the template
       * editor calls this before every save and refuses to save while any rule with a score above
       * zero stands (`SpamValidation.tsx`). Failing the call would leave the editor unable to save
       * at all.
       */
      POST: async ({ request }) => {
        const body = await parseJsonBody(request)

        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          return Response.json(
            { error: { message: 'Body must be an object with a subject and content' } },
            { status: 400 }
          )
        }

        const { subject, content } = body as Partial<ValidateSpamBody>
        if (typeof subject !== 'string' || typeof content !== 'string') {
          return Response.json(
            { error: { message: 'subject and content must both be strings' } },
            { status: 400 }
          )
        }

        const response: ValidateSpamResponse = { rules: [] }
        return Response.json(response)
      },
    }),
  },
})
