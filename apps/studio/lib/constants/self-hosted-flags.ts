/**
 * Fork: the ConfigCat flags a self-hosted Studio treats as on. Self-hosted, Studio loads no flags
 * (`FeatureFlagProvider enabled={IS_PLATFORM}` in `routes/__root.tsx`), so `useFlag` answers
 * `false` for every name; these values are what it answers instead. One list here rather than an
 * `|| !IS_PLATFORM` at each of a flag's call sites, which upstream keeps adding to.
 *
 * - `issuesInbox`: the Issues list, detail pages and home section, built on the advisor lints the
 *   fork's run-lints route serves. Its platform-only parts stay behind their own gates (health
 *   advisor flag, `IS_PLATFORM` signals).
 * - `storageVersioningPrivateAlpha`: offers the Storage object versioning feature preview, which
 *   the fork's storage routes serve (FORK.md). It stays opt-in (`useFeaturePreviews.ts`) and on
 *   only where the project's storage-api has versioning (`capabilities.object_versioning`).
 */
export const SELF_HOSTED_FLAGS = {
  issuesInbox: true,
  storageVersioningPrivateAlpha: true,
}
