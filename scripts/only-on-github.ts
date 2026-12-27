/**
 * Browser tests run on GitHub, never on a laptop (owner 2026-12-27: "e2e test on git only not here"; notes were not
 * enough: "how to force all my rules ?"). Every Playwright config calls this first, so no command can start them here.
 */
export function onlyOnGitHub(env: Record<string, string | undefined> = process.env) {
  if (env.GITHUB_ACTIONS === 'true') return;
  throw new Error('Browser tests run on GitHub only. Push the branch to `v2`, which runs everything and deploys nothing, and read the result there.');
}
