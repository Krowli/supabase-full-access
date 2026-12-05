import { createRootRoute, createRoute, RouterContextProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import { type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MobileSheetProvider } from '../Navigation/NavigationBar/MobileSheetContext'
import { ProjectLayout } from './index'
import type { MobileMenuContentProps } from './LayoutHeader/MobileMenuContent'
import { createTestRouter } from '@/tests/lib/custom-render'

/**
 * Fork: a multi-project Studio shows the building and failed screens on every page that needs the
 * database, the project home included (deploy/platform/SPEC.md M6). Without the flag, the layout
 * draws what upstream draws. The mocks are those of `index.test.tsx`.
 */

const flags = vi.hoisted(() => ({ multiProject: false }))

vi.mock('@/lib/constants/multi-project', () => ({
  get IS_MULTI_PROJECT() {
    return flags.multiProject
  },
}))

vi.mock('@/components/interfaces/MultiProject/ProvisioningState', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/components/interfaces/MultiProject/ProvisioningState')
  >()),
  ProvisioningState: ({ status }: { status?: string }) => (
    <div data-testid="provisioning-state">{status}</div>
  ),
}))

const { mockSetSelectedDatabaseId, mockSetMobileMenuOpen } = vi.hoisted(() => ({
  mockSetSelectedDatabaseId: vi.fn(),
  mockSetMobileMenuOpen: vi.fn(),
}))

const { mockAddBanner, mockDismissBanner, mockProjectState, mockUseLocalStorageQuery } = vi.hoisted(
  () => ({
    mockAddBanner: vi.fn(),
    mockDismissBanner: vi.fn(),
    mockProjectState: {
      current: {
        ref: 'default',
        name: 'Project 1',
        status: 'ACTIVE_HEALTHY',
        postgrestStatus: 'ONLINE',
        infra_compute_size: undefined as string | undefined,
        integration_source: null as string | null,
      },
    },
    mockUseLocalStorageQuery: vi.fn(),
  })
)

vi.mock('common', () => ({
  useParams: () => ({ ref: 'default' }),
  mergeRefs:
    (..._refs: any[]) =>
    (_value: unknown) => {},
  IS_PLATFORM: false,
  LOCAL_STORAGE_KEYS: {
    FREE_MICRO_UPGRADE_BANNER_DISMISSED_AT: (ref: string) =>
      `free-micro-upgrade-banner-dismissed-at-${ref}`,
    PROJECT_INTEGRATION_BANNER_DISMISSED: (ref: string, integrationSource: string) =>
      `project-integration-banner-dismissed-${ref}-${integrationSource}`,
  },
  isFeatureEnabled: () => false,
  useFlag: () => false,
}))

vi.mock('motion/react', () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
    create: (Component: any) => Component,
  },
}))

vi.mock('ui', async () => ({
  ...(await import('ui/src/components/shadcn/ui/resizable')),
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
  Alert: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  AlertDescription: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  AlertTitle: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  CommandInput: { displayName: 'CommandInput' },
  Command: { displayName: 'Command' },
  CommandGroup: { displayName: 'CommandGroup' },
  CommandItem: { displayName: 'CommandItem' },
  CommandList: { displayName: 'CommandList' },
  LogoLoader: () => <div data-testid="logo-loader" />,
  Sidebar: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  SidebarContent: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  SidebarFooter: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  SidebarGroup: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  SidebarMenu: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  SidebarMenuButton: (props: any) => <div {...props} />,
  SidebarMenuItem: (props: any) => <div {...props} />,
  useIsMobile: () => false,
  useSidebar: () => ({ setOpen: vi.fn() }),
}))

vi.mock('ui-patterns/MobileSheetNav/MobileSheetNav', () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock('../editors/EditorsLayout.hooks', () => ({
  useEditorType: () => undefined,
}))

vi.mock('../MainScrollContainerContext', () => ({
  useMainScrollContainer: () => null,
  useSetMainScrollContainer: () => () => {},
}))

vi.mock('./BuildingState', () => ({ default: () => null }))
vi.mock('./ConnectingState', () => ({ default: () => null }))
vi.mock('./LoadingState', () => ({ LoadingState: () => null }))
vi.mock('./PausedState/ProjectPausedState', () => ({ ProjectPausedState: () => null }))
vi.mock('./PauseFailedState', () => ({ PauseFailedState: () => null }))
vi.mock('./PausingState', () => ({ PausingState: () => null }))
vi.mock('./ProductMenuBar', () => ({
  ProductMenuBar: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('./ResizingState', () => ({ ResizingState: () => null }))
vi.mock('./RestartingState', () => ({ default: () => null }))
vi.mock('./RestoreFailedState', () => ({ RestoreFailedState: () => null }))
vi.mock('./RestoringState', () => ({ RestoringState: () => null }))
vi.mock('./UpgradingState', () => ({ UpgradingState: () => null }))

vi.mock('@/components/interfaces/BranchManagement/CreateBranchModal', () => ({
  CreateBranchModal: () => null,
}))
vi.mock('@/components/interfaces/ProjectAPIDocs/ProjectAPIDocs', () => ({
  ProjectAPIDocs: () => null,
}))
vi.mock('@/components/ui/ResourceExhaustionWarningBanner/ResourceExhaustionWarningBanner', () => ({
  ResourceExhaustionWarningBanner: () => null,
}))
vi.mock('@/components/ui/ButtonTooltip', () => ({
  ButtonTooltip: ({ children, ...props }: any) => (
    <button tabIndex={0} {...props}>
      {children}
    </button>
  ),
}))
vi.mock('@/components/ui/PartnerIcon', () => ({
  default: () => <div data-testid="partner-icon" />,
}))

vi.mock('@/hooks/custom-content/useCustomContent', () => ({
  useCustomContent: () => ({ appTitle: 'Supabase' }),
}))

vi.mock('@/hooks/misc/useLocalStorage', () => ({
  useLocalStorageQuery: (...args: unknown[]) => mockUseLocalStorageQuery(...args),
}))

vi.mock('@/components/ui/BannerStack/BannerStackProvider', () => ({
  BANNER_ID: {
    FREE_MICRO_UPGRADE: 'free-micro-upgrade-banner',
  },
  useBannerStack: () => ({
    addBanner: mockAddBanner,
    dismissBanner: mockDismissBanner,
    banners: [],
  }),
}))

vi.mock('@/components/ui/BannerStack/Banners/BannerFreeMicroUpgrade', () => ({
  BannerFreeMicroUpgrade: () => null,
}))

vi.mock('@/data/usage/resource-warnings-query', () => ({}))

vi.mock('@/hooks/misc/useSelectedOrganization', () => ({
  useSelectedOrganizationQuery: () => ({
    data: { name: 'Organization 1', slug: 'org-1' },
  }),
}))

vi.mock('@/hooks/misc/useSelectedProject', () => ({
  useSelectedProjectQuery: () => ({ data: mockProjectState.current }),
}))

vi.mock('@/hooks/misc/withAuth', () => ({
  withAuth: (Component: any) => Component,
}))

vi.mock('@/hooks/ui/useFlag', () => ({
  usePHFlag: () => undefined,
}))

vi.mock('@/state/app-state', () => ({
  useAppStateSnapshot: () => ({
    mobileMenuOpen: false,
    showSidebar: false,
    setMobileMenuOpen: mockSetMobileMenuOpen,
  }),
}))

vi.mock('@/state/database-selector', () => ({
  useDatabaseSelectorStateSnapshot: () => ({
    setSelectedDatabaseId: mockSetSelectedDatabaseId,
  }),
}))

vi.mock('./LayoutHeader/MobileMenuContent', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./LayoutHeader/MobileMenuContent')>()
  return {
    ...actual,
    MobileMenuContent: ({
      currentProductMenuHeader,
      currentProductMenu,
    }: MobileMenuContentProps) => (
      <div>
        {currentProductMenuHeader}
        {currentProductMenu}
      </div>
    ),
  }
})

vi.mock('../Navigation/ProductMenuBar', () => ({
  ProductMenuBar: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const HOME = '/project/default'
const EDITOR = '/project/default/editor'
const SETTINGS = '/project/default/settings/general'
const PROJECT_LIST = '/org/default-org-slug'

const createProjectRouter = async (url: string) => {
  const rootRoute = createRootRoute()
  const routes = [
    '/project/$ref',
    '/project/$ref/editor',
    '/project/$ref/settings/general',
    '/org/$slug',
  ].map((path) => createRoute({ getParentRoute: () => rootRoute, path }))
  const router = createTestRouter(url, rootRoute.addChildren(routes))
  await router.load()
  return router
}

const renderPage = async (url: string, status: string) => {
  mockProjectState.current = { ...mockProjectState.current, status }
  const router = await createProjectRouter(url)
  render(
    <RouterContextProvider router={router}>
      <MobileSheetProvider>
        <ProjectLayout product="Database">
          <div data-testid="page" />
        </ProjectLayout>
      </MobileSheetProvider>
    </RouterContextProvider>
  )
  return router
}

beforeEach(() => {
  flags.multiProject = false
  mockUseLocalStorageQuery.mockImplementation(() => [false, vi.fn(), { isSuccess: true }])
  mockProjectState.current = {
    ref: 'default',
    name: 'Project 1',
    status: 'ACTIVE_HEALTHY',
    postgrestStatus: 'ONLINE',
    infra_compute_size: undefined,
    integration_source: null,
  }
})

describe('ProjectLayout with the multi-project flag', () => {
  beforeEach(() => {
    flags.multiProject = true
  })

  it.each([
    [HOME, 'COMING_UP'],
    [HOME, 'INIT_FAILED'],
    [EDITOR, 'INIT_FAILED'],
    [EDITOR, 'UNKNOWN'],
  ])('shows provisioning on %s while the project is %s', async (url, status) => {
    await renderPage(url, status)

    expect(screen.getByTestId('provisioning-state')).toHaveTextContent(status)
    expect(screen.queryByTestId('page')).not.toBeInTheDocument()
  })

  it('keeps settings reachable for a failed project, so it can be deleted', async () => {
    await renderPage(SETTINGS, 'INIT_FAILED')

    expect(screen.getByTestId('page')).toBeInTheDocument()
    expect(screen.queryByTestId('provisioning-state')).not.toBeInTheDocument()
  })

  it.each([HOME, EDITOR, SETTINGS])(
    'sends default without a stack (REMOVED) to the project list from %s',
    async (url) => {
      const router = await renderPage(url, 'REMOVED')

      await waitFor(() => expect(router.state.location.pathname).toBe(PROJECT_LIST))
      expect(screen.queryByTestId('page')).not.toBeInTheDocument()
    }
  )

  it('shows a project being deleted on its database pages', async () => {
    await renderPage(EDITOR, 'GOING_DOWN')

    expect(screen.getByTestId('provisioning-state')).toHaveTextContent('GOING_DOWN')
  })

  it('shows the page once the project is running', async () => {
    await renderPage(HOME, 'ACTIVE_HEALTHY')

    expect(screen.getByTestId('page')).toBeInTheDocument()
    expect(screen.queryByTestId('provisioning-state')).not.toBeInTheDocument()
  })
})

describe('ProjectLayout without the flag', () => {
  it.each([
    [HOME, 'COMING_UP'],
    [HOME, 'INIT_FAILED'],
    [EDITOR, 'INIT_FAILED'],
  ])('draws %s for a %s project as upstream does', async (url, status) => {
    await renderPage(url, status)

    expect(screen.getByTestId('page')).toBeInTheDocument()
    expect(screen.queryByTestId('provisioning-state')).not.toBeInTheDocument()
  })

  it('leaves a REMOVED default where upstream puts it', async () => {
    const router = await renderPage(HOME, 'REMOVED')

    expect(screen.getByTestId('page')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(HOME)
  })
})
