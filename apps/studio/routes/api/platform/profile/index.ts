import { createFileRoute } from '@tanstack/react-router'

import { createApiHandlers } from '@/lib/api/apiWrapper'
import { isMultiProject } from '@/lib/api/self-hosted/project-context'
import { profileProjects } from '@/lib/api/self-hosted/project-list'
import { DEFAULT_PROJECT } from '@/lib/constants/api'

export const Route = createFileRoute('/api/platform/profile/')({
  server: {
    handlers: createApiHandlers({
      // Platform specific endpoint
      GET: async () => {
        const response = {
          id: 1,
          primary_email: 'johndoe@supabase.io',
          username: 'johndoe',
          first_name: 'John',
          last_name: 'Doe',
          organizations: [
            {
              id: 1,
              name: process.env.DEFAULT_ORGANIZATION_NAME || 'Default Organization',
              slug: 'default-org-slug',
              billing_email: 'billing@supabase.co',
              projects: [{ ...DEFAULT_PROJECT, connectionString: '' }],
            },
          ],
        }
        if (isMultiProject()) response.organizations[0].projects = await profileProjects() // Fork
        return Response.json(response)
      },
    }),
  },
})
