import { createFileRoute } from '@tanstack/react-router'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { selfHostedSupabaseAdmin as supabase } from '@/lib/api/self-hosted-admin'
import {
  getStoragePublicOrigin,
  missingStoragePublicUrlResponse,
  remapStoragePublicUrl,
} from '@/lib/api/self-hosted/storage'

export const Route = createFileRoute('/api/platform/storage/$ref/buckets/$id/objects/public-url')({
  server: {
    handlers: createApiHandlers({
      POST: async ({ request, params }) => {
        const { path, options } = await parseJsonBody<{
          path: string
          options?: { versionId?: string }
        }>(request)

        const publicOrigin = getStoragePublicOrigin()
        if (!publicOrigin) return missingStoragePublicUrlResponse()

        // Fork: `options.versionId` points at that version of the file (FORK.md, object versioning).
        // The other options are left out, as before.
        const versionId = options?.versionId
        const { data } = supabase.storage
          .from(params.id)
          .getPublicUrl(path, versionId ? { versionId } : undefined)

        // change the domain name to the SUPABASE_PUBLIC_URL since SUPABASE_URL is not accessible from the client
        data.publicUrl = remapStoragePublicUrl(data.publicUrl, publicOrigin)

        return Response.json(data)
      },
    }),
  },
})
