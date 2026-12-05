import { createFileRoute, Navigate } from '@tanstack/react-router'

export const Route = createFileRoute('/project/$ref/settings/api')({
  component: ApiSettings,
  // Page is a redirect that renders nothing; SettingsLayout
  // (the sidebar shell) shouldn't render around it.
  staticData: { skipSettingsLayout: true },
})

function ApiSettings() {
  const { ref } = Route.useParams()

  // Fork: the Data API integration page works self-hosted too, so both environments land there.
  return (
    <Navigate
      to="/project/$ref/integrations/$id/$pageId"
      params={{ ref, id: 'data_api', pageId: 'overview' }}
      replace
    />
  )
}
