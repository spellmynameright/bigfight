# Releasing Big Fight

The game and room server ship together from `spellmynameright/bigfight`. Production follows
`main` and requires the `validate` job to pass on the exact commit it builds.

## Check the runner before preparing a release

Install dependencies with `npm ci` and sign in to GitHub CLI. Run `npm run release:check`
from the checkout you intend to ship.
It reads the proposed workflow and current repository settings. It does not start a job,
change the runner configuration or grant permission to use a runner.

- The [validation workflow](../.github/workflows/validate.yml) chooses the first nonempty
  variable among `GARRISON_RUNNER`, `HEAVY_RUNNER`, `LHS_RUNNER`. Without one it
  uses `ubuntu-latest` only while `spellmynameright/bigfight` is public. This job is approved
  to use GitHub's [free standard public runners](https://docs.github.com/en/billing/concepts/product-billing/github-actions).
- The [legacy Pages workflow](../.github/workflows/deploy.yml) skips its redirect jobs
  when those variables are absent. A skipped redirect tells you nothing about validation.
- Push access alone cannot register a runner. A repository administrator must arrange an
  isolated runner for a public project and prove the job works on it before setting a label.
  Check both workflows because they share the runner settings.

Before making the repository private, test an isolated self-hosted runner and give the
production host read access to the private source and check results. Without a runner,
validation will skip and production will stay on the last successful build. Confirm the
host can still read the release commit and its checks after the visibility change.

## Validate and ship

1. Fetch `origin/main`, integrate any changes and run the [local checks](../README.md#tech)
   on the release tree. Use the default base path for the browser tests.
2. Push the approved commit to `main`. Record the full commit ID from
   `git rev-parse HEAD` and confirm it matches `git ls-remote origin refs/heads/main`.
3. Find the matching push in **Validate main**. Check the branch and full commit ID before
   watching the run with `gh run watch RUN_ID --exit-status`. A skipped or failed
   `validate` job leaves the previous release live.
4. The host checks for updates every five minutes. Once validation passes, it builds
   [the production image](../server/Dockerfile) with the commit ID as `RELEASE_ID`
   and checks the replacement before serving it. Fly deployments are for staging only.

## Verify production

Run this from the clean release checkout after the host updates. The release is complete
when the public version, the release commit and the current remote branch all agree, and
both the game and the server respond.

```sh
set -eu
sha=$(git rev-parse HEAD)
test "$sha" = "$(git ls-remote origin refs/heads/main | cut -f1)"
curl -fsS --max-time 15 "https://playbigfight.com/version.json?release=$sha" |
  node -e '
    const version = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    console.log(version)
    if (version.buildId !== process.argv[1] || version.releaseId !== process.argv[1]) process.exit(1)
  ' "$sha"
curl -fsS --max-time 15 -o /dev/null https://playbigfight.com/healthz
curl -fsS --max-time 15 -o /dev/null https://playbigfight.com/
```
