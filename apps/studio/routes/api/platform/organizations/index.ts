import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'

export const Route = createFileRoute('/api/platform/organizations/')({
  server: {
    handlers: createApiHandlers({
      // Platform specific endpoint
      GET: () =>
        Response.json([
          {
            id: 1,
            name: process.env.DEFAULT_ORGANIZATION_NAME || 'Default Organization',
            slug: 'default-org-slug',
            billing_email: 'billing@supabase.co',
            plan: {
              id: 'enterprise',
              name: 'Enterprise',
            },
            // Fork: there is no spend cap self-hosted — nobody is billed for anything. Several
            // settings pages read this flag to decide whether a usage-based field may be edited at
            // all (the Realtime rate limits, the Storage max file size), and a missing flag reads
            // as "spend cap on" and disables them.
            usage_billing_enabled: true,
          },
        ]),
    }),
  },
})
