import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { resetTemplate, TEMPLATE_IDS, type TemplateId } from '@/lib/api/self-hosted/auth-config'

/**
 * The id in the path as `TEMPLATE_IDS` spells it, or `undefined` for anything else.
 *
 * The client sends lower kebab case: `ResetTemplateDialog.tsx` passes the id through
 * `getAuthTemplateType`, which is `id.toLowerCase().replace(/_/g, '-')`, so `MAGIC_LINK` arrives as
 * `magic-link`. Case and separator are both normalised, so the snake-cased spelling the sibling
 * `content` route takes is accepted here too rather than 404ing for no reason a caller could see.
 */
function templateIdOf(raw: string | undefined): TemplateId | undefined {
  if (typeof raw !== 'string') return undefined

  const id = raw.toUpperCase().replaceAll('-', '_')
  return (TEMPLATE_IDS as readonly string[]).includes(id) ? (id as TemplateId) : undefined
}

export const Route = createFileRoute('/api/platform/auth/$ref/templates/$template/reset')({
  server: {
    handlers: createApiHandlers({
      /**
       * Drops the subject and body the UI saved for one template, putting GoTrue back on its
       * built-in one, and answers with the config as it now stands — the client writes that
       * straight into its auth-config cache.
       */
      POST: async ({ params }) => {
        const id = templateIdOf(params.template)
        if (id === undefined) {
          return Response.json({ error: { message: 'Unknown template' } }, { status: 404 })
        }

        return Response.json(await resetTemplate(id))
      },
    }),
  },
})
