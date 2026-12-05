import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Route as NewProjectRoute } from '@/routes/new-project'
import { Route as WizardRoute } from '@/routes/new/$slug'
import { renderRoute } from '@/tests/lib/route-render'

/**
 * Fork: which form "New project" opens (deploy/platform/SPEC.md M6). Upstream's `/new/<slug>` sends
 * a multi-project Studio to `/new-project`; without the flag nothing changes and `/new-project`
 * does not exist.
 */

const flags = vi.hoisted(() => ({ multiProject: false }))

vi.mock('@/lib/constants/multi-project', () => ({
  get IS_MULTI_PROJECT() {
    return flags.multiProject
  },
}))

vi.mock('@/components/interfaces/ProjectCreation/ProjectCreationForm', () => ({
  ProjectCreationForm: () => <div data-testid="upstream-form" />,
}))

vi.mock('@/components/interfaces/MultiProject/NewProjectForm', () => ({
  NewProjectForm: () => <div data-testid="fork-form" />,
}))

vi.mock('@/components/layouts/DefaultLayout', () => ({
  DefaultLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

// keep the wizard column markup but skip the auth guard
vi.mock(import('@/components/layouts/WizardLayout'), async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, default: actual.WizardLayoutWithoutAuth }
})

const renderWizard = () =>
  renderRoute(WizardRoute, { routeId: '/new/$slug', url: '/new/default-org-slug' })

const renderNewProject = () =>
  renderRoute(NewProjectRoute, { routeId: '/new-project', url: '/new-project' })

beforeEach(() => {
  flags.multiProject = false
})

describe('without the multi-project flag', () => {
  it('/new/<slug> shows upstream form', async () => {
    const { router } = await renderWizard()

    expect(screen.getByTestId('upstream-form')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/new/default-org-slug')
  })

  it('/new-project sends the visitor home', async () => {
    const { router } = await renderNewProject()

    expect(screen.queryByTestId('fork-form')).not.toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })
})

describe('with the multi-project flag', () => {
  beforeEach(() => {
    flags.multiProject = true
  })

  it('/new/<slug> goes to /new-project without drawing upstream form', async () => {
    const { router } = await renderWizard()

    expect(screen.queryByTestId('upstream-form')).not.toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/new-project'))
  })

  it('/new-project shows the fork form', async () => {
    const { router } = await renderNewProject()

    expect(screen.getByTestId('fork-form')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/new-project')
  })
})
