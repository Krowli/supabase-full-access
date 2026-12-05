import { createFileRoute, Navigate } from '@tanstack/react-router'

import { NewProjectForm } from '@/components/interfaces/MultiProject/NewProjectForm'
import { DefaultLayout } from '@/components/layouts/DefaultLayout'
import WizardLayout from '@/components/layouts/WizardLayout'
import { useCustomContent } from '@/hooks/custom-content/useCustomContent'
import { IS_MULTI_PROJECT } from '@/lib/constants/multi-project'
import { buildStudioPageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/new-project')({
  component: NewProjectRoute,
})

/**
 * Fork: "New project" on a multi-project self-hosted Studio (deploy/platform/SPEC.md M6). Laid out
 * like upstream's `routes/new/$slug.tsx`. Without `NEXT_PUBLIC_IS_MULTI_PROJECT` the page does not
 * exist: it sends the visitor home.
 */
function NewProjectRoute() {
  if (!IS_MULTI_PROJECT) return <Navigate to="/" replace />

  return (
    <DefaultLayout hideMobileMenu headerTitle="New project">
      <WizardLayout>
        <NewProjectPage />
      </WizardLayout>
    </DefaultLayout>
  )
}

function NewProjectPage() {
  const { appTitle } = useCustomContent(['app:title'])

  return (
    <>
      <title>
        {buildStudioPageTitle({ section: 'New Project', brand: appTitle || 'Supabase' })}
      </title>
      <NewProjectForm />
    </>
  )
}
