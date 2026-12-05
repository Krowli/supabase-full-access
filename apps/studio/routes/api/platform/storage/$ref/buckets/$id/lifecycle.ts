import { createFileRoute } from '@tanstack/react-router'
import type { components } from 'api-types'

import { parseJsonBody } from '@/lib/api/apiHelpers'
import { createApiHandlers } from '@/lib/api/apiWrapper'
import { selfHostedSupabaseAdmin as supabase } from '@/lib/api/self-hosted-admin'
import { storageErrorResponse } from '@/lib/api/self-hosted/storage'

/**
 * Fork: a bucket's lifecycle policy (FORK.md, object versioning). storage-api keeps it under
 * `/bucket/:id/lifecycle` with camelCase fields; the platform's contract is snake_case, so both
 * directions are mapped here. storage-api stores the rules but nothing in it applies them, which
 * the bucket settings say self-hosted.
 */

type LifecycleBody = components['schemas']['UpdateBucketLifecycleBody']
type LifecycleResponse = components['schemas']['BucketLifecycleResponse_Output']
type BucketLifecycleConfiguration = Parameters<typeof supabase.storage.updateBucketLifecycle>[1]

const toConfiguration = (rules: LifecycleBody['rules']): BucketLifecycleConfiguration => ({
  rules: rules.map((rule) => ({
    ...(rule.id ? { id: rule.id } : {}),
    status: rule.status,
    filter: rule.filter,
    noncurrentVersionExpiration: {
      noncurrentDays: rule.noncurrent_version_expiration?.noncurrent_days,
      ...(rule.noncurrent_version_expiration?.newer_noncurrent_versions !== undefined
        ? { newerNoncurrentVersions: rule.noncurrent_version_expiration.newer_noncurrent_versions }
        : {}),
    },
  })),
})

const toResponse = (configuration: BucketLifecycleConfiguration): LifecycleResponse => ({
  rules: (configuration.rules ?? []).map((rule) => ({
    ...(rule.id ? { id: rule.id } : {}),
    status: rule.status,
    filter: rule.filter,
    ...(rule.noncurrentVersionExpiration
      ? {
          noncurrent_version_expiration: {
            noncurrent_days: rule.noncurrentVersionExpiration.noncurrentDays,
            ...(rule.noncurrentVersionExpiration.newerNoncurrentVersions !== undefined
              ? {
                  newer_noncurrent_versions:
                    rule.noncurrentVersionExpiration.newerNoncurrentVersions,
                }
              : {}),
          },
        }
      : {}),
  })),
})

/**
 * storage-api answers HTTP 400 with the real status in the body's `statusCode` (`"404"` for
 * NoSuchLifecycleConfiguration, `"409"` for FeatureNotEnabled), which storage-js keeps as
 * `statusCode`. The client reads a 404 as "no policy", so that status wins over the HTTP one.
 */
const lifecycleErrorResponse = (error: { message: string; statusCode?: string }) =>
  storageErrorResponse({ message: error.message, statusCode: error.statusCode })

export const Route = createFileRoute('/api/platform/storage/$ref/buckets/$id/lifecycle')({
  server: {
    handlers: createApiHandlers({
      GET: async ({ params }) => {
        const { data, error } = await supabase.storage.getBucketLifecycle(params.id)
        if (error) return lifecycleErrorResponse(error)

        return Response.json(toResponse(data))
      },
      PUT: async ({ request, params }) => {
        const { rules } = (await parseJsonBody<Partial<LifecycleBody> | null>(request)) ?? {}
        if (!Array.isArray(rules)) {
          return Response.json({ error: { message: 'rules must be an array' } }, { status: 400 })
        }

        const { data, error } = await supabase.storage.updateBucketLifecycle(
          params.id,
          toConfiguration(rules)
        )
        if (error) return lifecycleErrorResponse(error)

        return Response.json(toResponse(data))
      },
      DELETE: async ({ params }) => {
        const { data, error } = await supabase.storage.deleteBucketLifecycle(params.id)
        if (error) return lifecycleErrorResponse(error)

        return Response.json(data)
      },
    }),
  },
})
