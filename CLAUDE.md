# ACS admin: rules for every bot and developer

The Next.js admin panel for Adventist Community Services.

## Branch flow

- Branch from `staging` in your own worktree and open the PR into `staging`. Merge your own PR
  when `Guards` and `CI tests` are green and nothing is running on `staging`
  (`gh run list --branch staging --status in_progress`). Every merge redeploys the staging site.
- `main` is production. `.github/workflows/release.yml` releases it on weekdays at 12:30 and
  17:30 Sydney: it opens one `release/auto-*` PR from the newest green `staging` commit, and
  GitHub merges it when `Guards` and `CI tests` pass. A failed release opens a "Release is
  blocked" issue; fix it on `staging`. Never push to `main` or merge into it yourself.
- Since 2026-12-11. Before that, PRs went straight into `main` and `staging` fell three months
  behind. If `staging` ever lacks a commit that is on `main`, merge `main` into `staging` first
  (a merge commit, never a force push).

## Every bug fix ships with its rule

- Every bug fix ships with a lint rule that would have caught it, in the same PR
  (`lint/BUG-RULES.md`, "Adding a rule").
- If no static rule can catch it, say so in the PR and add a regression test instead.
  List it in `lint/BUG-RULES.md` under "Regression tests instead".
- A bug a person could see in the browser also gets a test that fails before the fix
  and passes after.
- Old hits are listed in `eslint-suppressions.json`. The list only shrinks: after you fix
  one, run `npx eslint . --prune-suppressions`. Never add to it to let a new hit pass.

## Before shipping

Run `npm run guards`, `npm test` and `npm run build`. All three must pass.
The build needs `NEXT_PUBLIC_API_BASE_URL`; any URL works for a local check.

## Checks

`npm run guards` runs every static check below. The Guards check runs the same command
on every PR.

| Rule | Enforced by |
|---|---|
| Each fixed bug stays fixed (register: `lint/BUG-RULES.md`) | `npm run lint` (plugin `acs`, `lint/rules.mjs`) |
| Only `src/lib/config.ts` reads the API base URL | `acs/api-base-from-config` |
| A failed response's error is read with `readErrorMessage` (`src/lib/errorMessage.ts`) | `acs/error-body-parsed-safely` |
| The user, role and team-member screens show the API's refusal message, never a fixed text | `acs/refusal-message-shown` |
| A fetch's reply is kept and its `ok` checked | `acs/fetch-reply-checked` |
| A token or password goes in the request body, never in a fetch URL | `acs/secret-not-in-api-url` |
| A page calls `useSearchParams()` only inside `<Suspense>` | `acs/search-params-in-suspense` |
| Permission checks go through `grants()` / `hasFullAccess()` in `src/lib/permissions.ts`, which match the API | `acs/permission-check-via-grants`, `src/lib/permissions.test.ts` |
| The types check | `npm run typecheck` |
| Test files are never gitignored | `node lint/checks.mjs tests-tracked` |
| A deploy never cancels a running deploy | `node lint/checks.mjs deploy-never-cancels` |
| Guards and CI tests hold no secrets (in any syntax), credential variables or write access | `node lint/checks.mjs ci-runner-safe` |
| A job that publishes or deploys production runs only from `main` | `node lint/checks.mjs production-from-main` |
| Third-party actions are pinned to a commit, with the tag in a comment | `node lint/checks.mjs actions-pinned` |
| A Dockerfile copies `package-lock.json` and installs with `npm ci` | `node lint/checks.mjs dockerfile-uses-lock` |
| No tracked file holds a database or mail password | `node lint/checks.mjs no-inline-passwords` |
| No workflow reads a credential from a variable (variables are printed in the public run log) | `node lint/checks.mjs no-credential-vars` |
| The release bot merges only a release PR it opened, from this repo, whose head is on `staging` | `lint/release-to-main.test.mjs` |
| Unit tests and the production build pass | `npm test`, `npm run build` (the CI tests check) |

## CI

- Every PR into `staging` or `main` runs two checks:
  - `Guards` (`.github/workflows/guards.yml`) runs `npm run guards`, drafts included.
  - `CI tests` (`.github/workflows/test.yml`) runs `npm test` and the build. Drafts skip
    them and `CI tests` fails with "Not tested yet". Run `gh pr ready` and they run once.
    `CI tests` is the check to make required.
- `CI tests` also runs after every merge to `staging` or `main`. A red run opens a
  "<branch> is red" issue (`red-alert.yml`), and whoever merged fixes it next.
- The repository variable `CI_RUNNER` moves Guards and CI tests onto morpheus
  (`["self-hosted","morpheus-ci"]`, no Actions cost). Unset, they run on GitHub's
  machines. PR code runs there, so those two workflows never use secrets or write access.
