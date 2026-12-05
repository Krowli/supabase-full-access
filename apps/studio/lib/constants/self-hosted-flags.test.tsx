import { renderHook } from '@testing-library/react'
import { FeatureFlagContext, useFlag, type FeatureFlagContextType } from 'common'
import type { PropsWithChildren } from 'react'
import { describe, expect, it } from 'vitest'

import { SELF_HOSTED_FLAGS } from './self-hosted-flags'

const flagOf = (name: string, value: FeatureFlagContextType) =>
  renderHook(() => useFlag(name), {
    wrapper: ({ children }: PropsWithChildren) => (
      <FeatureFlagContext.Provider value={value}>{children}</FeatureFlagContext.Provider>
    ),
  }).result.current

describe('self-hosted flag fallback', () => {
  it('answers the fallback while no ConfigCat flags are loaded', () => {
    const value = { configcat: {}, posthog: {}, fallbackFlags: SELF_HOSTED_FLAGS }

    expect(flagOf('issuesInbox', value)).toBe(true)
    expect(flagOf('storageVersioningPrivateAlpha', value)).toBe(true)
    expect(flagOf('someOtherFlag', value)).toBe(false)
  })

  it('answers false without a fallback, as upstream does', () => {
    expect(flagOf('issuesInbox', { configcat: {}, posthog: {} })).toBe(false)
  })

  it('lets loaded ConfigCat flags win over the fallback', () => {
    const value = {
      configcat: { issuesInbox: false },
      posthog: {},
      fallbackFlags: SELF_HOSTED_FLAGS,
    }

    expect(flagOf('issuesInbox', value)).toBe(false)
  })
})
