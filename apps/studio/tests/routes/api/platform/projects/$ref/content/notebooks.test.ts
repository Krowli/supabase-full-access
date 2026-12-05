import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { generateDeterministicUuid } from '@/lib/api/snippets.browser'
import { Route as CountRoute } from '@/routes/api/platform/projects/$ref/content/count'
import { Route as ContentRoute } from '@/routes/api/platform/projects/$ref/content/index'
import { Route as ItemRoute } from '@/routes/api/platform/projects/$ref/content/item/$id'
import { callRoute } from '@/tests/lib/server-route'

const { snippetsDir } = vi.hoisted(() => ({ snippetsDir: { path: '' } }))

vi.mock('@/lib/constants', () => ({ IS_PLATFORM: false }))
vi.mock('@/lib/api/snippets.constants', () => ({
  get SNIPPETS_DIR() {
    return snippetsDir.path
  },
}))

const NOTEBOOK_ID = '3f0f7c1e-8a52-4c39-9d2a-2b8f1f0e6a01'
const SNIPPET_ID = generateDeterministicUuid([null, 'users.sql'])

const notebookBody = (name = 'Revenue') => ({
  id: NOTEBOOK_ID,
  name,
  type: 'notebook',
  visibility: 'project',
  content: { schema_version: 1, cells: [{ _tag: 'markdown_cell', text: '# Revenue' }] },
})

const BASE = 'http://localhost/api/platform/projects/default/content'

const call = async (
  route: typeof ContentRoute | typeof CountRoute | typeof ItemRoute,
  {
    method,
    path = '',
    query,
    params,
    body,
  }: {
    method: string
    path?: string
    query?: Record<string, string>
    params?: Record<string, string>
    body?: unknown
  }
): Promise<{ status: number; body: any }> => {
  const url = `${BASE}${path}${query ? `?${new URLSearchParams(query)}` : ''}`
  const response = await callRoute(
    route,
    new Request(url, {
      method,
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    }),
    { ref: 'default', ...params }
  )
  const text = await response.text()
  return { status: response.status, body: text === '' ? text : JSON.parse(text) }
}

const saveNotebook = (name?: string) =>
  call(ContentRoute, { method: 'PUT', body: notebookBody(name) })

describe('content API — notebooks next to SQL snippets', () => {
  beforeEach(() => {
    snippetsDir.path = mkdtempSync(join(tmpdir(), 'studio-content-'))
    writeFileSync(join(snippetsDir.path, 'users.sql'), 'select * from users;')
  })

  afterEach(() => {
    rmSync(snippetsDir.path, { recursive: true, force: true })
  })

  describe('PUT /content', () => {
    it('saves a notebook and answers with its cells carrying ids', async () => {
      const { status, body } = await saveNotebook()

      expect(status).toBe(200)
      expect(body).toMatchObject({ id: NOTEBOOK_ID, type: 'notebook', name: 'Revenue' })
      expect(body.content.cells[0]._id).toMatch(/^[0-9a-f-]{36}$/)
      expect(readdirSync(snippetsDir.path).sort()).toEqual(['.notebooks', 'users.sql'])
    })

    it('answers 400 for a notebook body it cannot accept', async () => {
      const { status } = await call(ContentRoute, {
        method: 'PUT',
        body: { ...notebookBody(), content: { schema_version: 1, cells: [{ _tag: 'nope' }] } },
      })

      expect(status).toBe(400)
      expect(existsSync(join(snippetsDir.path, '.notebooks'))).toBe(false)
    })

    it('still saves a SQL snippet as a .sql file', async () => {
      const { status } = await call(ContentRoute, {
        method: 'PUT',
        body: {
          id: generateDeterministicUuid([null, 'orders.sql']),
          name: 'orders',
          type: 'sql',
          visibility: 'user',
          content: { sql: 'select * from orders;', content_id: 'c', schema_version: '1.0' },
        },
      })

      expect(status).toBe(200)
      expect(readdirSync(snippetsDir.path).sort()).toEqual(['orders.sql', 'users.sql'])
    })
  })

  describe('GET /content', () => {
    it('lists only notebooks for type=notebook', async () => {
      await saveNotebook()

      const { status, body } = await call(ContentRoute, {
        method: 'GET',
        query: { type: 'notebook' },
      })

      expect(status).toBe(200)
      expect(body.data.map((row: { id: string }) => row.id)).toEqual([NOTEBOOK_ID])
    })

    it('lists only SQL snippets without a type, and no notebooks folder among them', async () => {
      await saveNotebook()

      const { body } = await call(ContentRoute, { method: 'GET' })

      expect(body.data.map((row: { name: string }) => row.name)).toEqual(['users'])
    })
  })

  describe('GET /content/item/$id', () => {
    it('answers with a notebook', async () => {
      await saveNotebook()

      const { status, body } = await call(ItemRoute, {
        method: 'GET',
        path: `/item/${NOTEBOOK_ID}`,
        params: { id: NOTEBOOK_ID },
      })

      expect(status).toBe(200)
      expect(body).toMatchObject({ id: NOTEBOOK_ID, type: 'notebook' })
    })

    it('still answers with a SQL snippet', async () => {
      const { status, body } = await call(ItemRoute, {
        method: 'GET',
        path: `/item/${SNIPPET_ID}`,
        params: { id: SNIPPET_ID },
      })

      expect(status).toBe(200)
      expect(body).toMatchObject({ id: SNIPPET_ID, type: 'sql' })
    })

    it('answers 404 for an id that is neither', async () => {
      const id = '6b1d2a44-0c3e-4f7a-8e19-5d7c9a3b2c02'
      const { status } = await call(ItemRoute, {
        method: 'GET',
        path: `/item/${id}`,
        params: { id },
      })

      expect(status).toBe(404)
    })
  })

  describe('DELETE /content', () => {
    it('deletes a notebook and a SQL snippet in one call', async () => {
      await saveNotebook()

      const { status, body } = await call(ContentRoute, {
        method: 'DELETE',
        query: { ids: `${NOTEBOOK_ID},${SNIPPET_ID}` },
      })

      expect(status).toBe(200)
      expect(body).toEqual([{ id: NOTEBOOK_ID }, { id: SNIPPET_ID }])
      expect(readdirSync(join(snippetsDir.path, '.notebooks'))).toEqual([])
      expect(existsSync(join(snippetsDir.path, 'users.sql'))).toBe(false)
    })
  })

  describe('GET /content/count', () => {
    it('counts notebooks as shared for type=notebook, the way Explorer reads them', async () => {
      await saveNotebook()

      const { body } = await call(CountRoute, {
        method: 'GET',
        path: '/count',
        query: { type: 'notebook' },
      })

      expect(body).toEqual({ shared: 1, favorites: 0, private: 0 })
    })

    it('counts notebooks matching a name', async () => {
      await saveNotebook('Revenue')

      const { body } = await call(CountRoute, {
        method: 'GET',
        path: '/count',
        query: { type: 'notebook', name: 'rev' },
      })

      expect(body).toEqual({ count: 1 })
    })

    it('still counts SQL snippets without a type', async () => {
      await saveNotebook()

      const { body } = await call(CountRoute, { method: 'GET', path: '/count' })

      expect(body).toEqual({ shared: 0, favorites: 0, private: 1 })
    })
  })
})
