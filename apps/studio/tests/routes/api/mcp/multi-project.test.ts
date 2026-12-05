import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Route } from '@/routes/api/mcp/index'
import { mswServer } from '@/tests/lib/msw'

/**
 * Fork: the self-hosted MCP server has no project in its URL and always served `default`. With a
 * project registry it refuses instead (deploy/platform/SPEC.md, M2/M3 status), so an MCP client
 * can never be pointed at one project's database while believing it has another.
 */

const { createSupabaseMcpServer } = vi.hoisted(() => ({ createSupabaseMcpServer: vi.fn() }))

vi.mock('@supabase/mcp-server-supabase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@supabase/mcp-server-supabase')>()
  createSupabaseMcpServer.mockImplementation(actual.createSupabaseMcpServer)
  return { ...actual, createSupabaseMcpServer }
})

function postMcp() {
  const handlers = Route.options.server?.handlers as {
    POST: (ctx: { request: Request }) => Promise<Response>
  }
  return handlers.POST({
    request: new Request('http://localhost/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    }),
  })
}

beforeEach(() => {
  // `search_docs` loads the docs GraphQL schema while listing tools.
  mswServer.use(
    http.get('https://supabase.com/docs/api/graphql', () =>
      HttpResponse.json({ data: { schema: 'type Query { ping: String }' } })
    )
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
  createSupabaseMcpServer.mockClear()
})

describe('/api/mcp with a project registry', () => {
  it.each([
    ['STUDIO_PROJECT_REGISTRY', '/data/registry.json'],
    ['STUDIO_PROJECT_REGISTRY_URL', 'http://control-plane:8080'],
  ])('refuses to start an MCP server when %s is set', async (name, value) => {
    vi.stubEnv(name, value)

    const response = await postMcp()

    expect(response.status).toBe(501)
    expect(await response.json()).toEqual({
      error: {
        message:
          'The MCP server is not available when Studio serves several projects: it cannot tell which project a client means',
      },
    })
    expect(createSupabaseMcpServer).not.toHaveBeenCalled()
  })

  it('serves default as before without one', async () => {
    vi.stubEnv('STUDIO_PROJECT_REGISTRY', undefined)
    vi.stubEnv('STUDIO_PROJECT_REGISTRY_URL', undefined)

    const response = await postMcp()

    expect(response.status).toBe(200)
    expect(createSupabaseMcpServer).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'default' })
    )
  })
})
