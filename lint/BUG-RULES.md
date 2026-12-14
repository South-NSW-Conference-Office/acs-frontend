# Bug rules: every fixed bug becomes a lint rule

Each rule here stops a bug we already shipped and fixed. `npm run guards` runs them all,
and the Guards check runs the same command on every PR.

**Fixing a bug? Add its rule in the same PR.** See "Adding a rule" below.

## How it fits together

| Piece | What it does |
|---|---|
| `lint/rules.mjs` | The ESLint rules (plugin `acs`). Plain JS, no installs. `ruleConfig` turns every rule on as an error. |
| `lint/rules.test.mjs` | Each rule's before-fix code must fail and its after-fix code must pass (`npm run test:guards`). |
| `lint/checks.mjs` | Checks ESLint can't express, one table (`CHECKS`). `npm run check` runs them all, `node lint/checks.mjs <name>` runs one. |
| `lint/checks.test.mjs` | Each check fails on a temp folder that has its bug and passes on one without it. |
| `eslint.config.mjs` | Turns the rules on, and turns a rule off for the one file allowed to do the thing it stops. |
| `eslint-suppressions.json` | Hits that already existed when a rule landed. They are allowed; any new hit fails. |

## The register

| Rule | Bug it stops | Fix commit(s) |
|---|---|---|
| `api-base-from-config` | With `NEXT_PUBLIC_API_BASE_URL` unset, every request went to `/undefined/api/...` and login failed with "Login failed (404)". A second fallback pointed at port 5001 while the backend listens on 5000. Flags `process.env.NEXT_PUBLIC_API_BASE_URL` anywhere but `src/lib/config.ts` (and tests); import `API_BASE_URL` from `@/lib/config`. | 4feb4ed (port), cc930ae (PR #10, call sites) |
| `error-body-parsed-safely` | A 401, 403, 413 or 502 with an HTML or empty body made `response.json()` throw, so people saw "Unexpected token <" instead of the real error. Flags `.json()` with no `.catch` inside `if (!response.ok) { ... }`; use `throw new Error(await readErrorMessage(response, 'Failed to ...'))` from `src/lib/errorMessage.ts`, which gives the API's `message` or `error`, else the fallback plus the status. | 4feb4ed (teamImageService), 60e216b (helper, 51 call sites) |
| `search-params-in-suspense` | The build failed on /teams with "useSearchParams() should be wrapped in a suspense boundary". Flags `useSearchParams()` called in the default export of a `src/app/**/page.tsx`; move it into a child component wrapped in `<Suspense>`. | 69ec86f |
| `permission-check-via-grants` | The panel had seven copies of "does this permission list allow X?" (AuthService, the permission context, the menu hook, the menu config, the permission resolver, the role editor, the role modal). They disagreed: only two knew that `services.manage` covers `services.create`, so the "Inscribe New Ministry" button vanished for church admins the API would have served (f7b11f9 fixed two copies "identically" and left five); some counted `'all'` as everything and some did not, so Settings stayed hidden for `'all'`. Every copy re-spells the wildcard test, so the rule flags `.includes('*')`, `.includes('all')`, `` .includes(`${resource}.*`) ``, `.indexOf('*')` and `=== '*'`. Use `grants()` or `hasFullAccess()` from `src/lib/permissions.ts`. Test: `src/lib/permissions.test.ts`. | f7b11f9, pending (claude/one-permission-check) |
| `permission-key-via-parser` | Roles > a role > Permissions > "Community Services" crashed the page with "Cannot read properties of undefined (reading 'charAt')". The API's permission catalog lists `manage_service_types`, a name with no dot, and `PermissionSwitch` and `PermissionCategory` split every key on `.` and read the action. Flags `.split('.')` on a value named `key`, `perm`, `granted` or `*permission*` (also inside `String(...)`). Use `parsePermissionKey()` from `src/lib/permissions.ts`, whose `named` kind has no action. Test: `src/components/PermissionCategory.test.tsx`. | pending (claude/permission-key-without-dot) |
| `refusal-message-shown` | The API refuses role and user changes with a message ("You cannot give permissions you do not hold: ...", "Role quota exceeded for ..."), but saving a role showed only "Failed to update role": `src/lib/rbac.ts` threw a fixed text without reading the body. Flags `throw new Error('...')` or `` new Error(`...`) `` inside `if (!response.ok)`; use `throw new Error(await readErrorMessage(response, 'Failed to ...'))`. On for the user, role and team-member screens only (list in `eslint.config.mjs`); the other services still throw fixed texts. Test: `src/app/roles/roleRefusalShown.test.tsx`. | pending (fix/admin-refusal-messages) |
| `fetch-reply-checked` | Editing a user sent POST and DELETE `/api/users/:id/roles` and threw the replies away, so a refused role change closed the modal as saved and the role stayed as it was. Flags a `fetch(...)` or `await fetch(...)` statement whose reply is dropped; keep it and check `ok`. Off for `src/lib/auth.ts`, whose logout clears the session whatever the API answers. Test: `src/components/UserModal.test.tsx`. | pending (fix/admin-refusal-messages) |
| `secret-not-in-api-url` | Opening an invitation asked `GET /api/auth/check-verification-token/${token}`. The API logged every request path, so each invitation token sat in its log, and whoever read it set the invited admin's password and signed in as them. The check is now `POST /api/auth/check-verification-token` with the token in the body (`src/app/verify-email/tokenNotInUrl.test.tsx`). Flags a `fetch` whose URL template interpolates a name with token, secret or password in it. | pending (fix/owasp-auth) |
| `links-use-safe-url` | The OWASP review (2026-12-14) saved a service website of `javascript:fetch(...)`. The service page rendered it as `<a href={website}>`, and so did the church, conference and union pages for their websites. React 19 swaps such a URL for one that only throws, so the click did nothing here, but on the public site (React 18) the same value ran the script. Every `href`, and every iframe `src`, built from data now goes through `safeUrl()` in `src/lib/safeUrl.ts`, which gives the URL back only for http(s), mailto, tel or a path in the panel, and undefined otherwise, so the page shows no link. Flags an `href` or iframe `src` that is not a string, a template whose fixed start sets the scheme (`` `tel:${phone}` ``, `` `/churches/${id}` ``), or a `safeUrl()` call. Its 6 hits are fixed (the sidebar's two are menu paths from code, wrapped so the rule has no exceptions). Test: `src/app/services/serviceWebsiteLink.test.tsx`, `src/lib/safeUrl.test.ts`. | pending (fix/owasp-links) |
| tsc: the service page's `teamId` type has `category`, not `type` (`src/app/services/[id]/page.tsx`) | The service page's "Team Type" row never showed: it read `teamId.type`, which the API never sends (a team has `category`). The creator and editor types also named `firstName`/`lastName`, which the API never sends (a user has `name`). Not a lint rule: the types now match the API, so reading the old fields fails the build. | this branch |
| `checks.mjs tests-tracked` | `.gitignore` listed `*.test.*`, so test files never reached git or CI; `/test` and `/tests` were still listed. Fails when `.gitignore` hides a sample test path. | 45e54a0 (`*.test.*`), pending (`/test`, `/tests`) |
| `checks.mjs deploy-never-cancels` | The production deploy set `cancel-in-progress: true`, so a second merge cancelled a running deploy halfway. Fails on that setting in any workflow whose name has "deploy". | pending (claude/guards-ci) |
| `checks.mjs ci-runner-safe` | Guards and CI tests can run on the morpheus runner (the `CI_RUNNER` variable), which runs PR code. Fails when `guards.yml` or `test.yml` uses a secret other than `GITHUB_TOKEN`, a deploy environment, write permission or the npm cache, or when another workflow names the runner. Copied from login-adventistbot `self-hosted-runner`. It matched only `secrets.<NAME>`, so `secrets['RELEASE_TOKEN']`, `toJSON(secrets)` and an SSH key kept in a variable (`vars.VPS_SSH_KEY`) passed. It now reads every `${{ }}`: any `secrets` but `secrets.GITHUB_TOKEN`, a `secrets:` key, and `vars` used whole, by index, or under a name with KEY, TOKEN, SECRET, PASS or CREDENTIAL fail. | pending (claude/guards-ci), pending (fix/owasp-ops) |
| `checks.mjs production-from-main` | `docker-deploy-production.yml` has "Run workflow", and its `build-and-push` job never checked the branch, so a run on any branch pushed that branch as the floating `production` tag, which snswserver pulls within 2 minutes. Every job of `release.yml`, and of a deploy workflow that runs on `main`, starts its `if:` with `github.ref == 'refs/heads/main'`, joined to the rest by `&&` only. | pending (fix/owasp-ops) |
| `checks.mjs actions-pinned` | `docker-deploy-staging.yml` handed the kylevps SSH key to `appleboy/ssh-action@v1.0.3`, and both deploy workflows ran `docker/*` actions by tag, so whoever moves a tag runs new code with the job's token. Only `actions/*` and `github/*` may go by tag; every other action names a commit, with its tag in a comment. | pending (fix/owasp-ops) |
| `checks.mjs dockerfile-uses-lock` | The public site's Dockerfile copied only `package.json` and ran `npm install`, so each production image picked its own dependency versions. A Dockerfile copies `package-lock.json` and installs with `npm ci`; `npm install -g` of a tool is fine. This repo already did. | pending (fix/owasp-ops) |
| `checks.mjs no-inline-passwords` | acs-backend's `migrations/add-community-meals.js` held the MongoDB Atlas user and password in a `mongodb+srv://` address. No tracked file may hold a mongodb, postgres, redis, amqp or smtp address with an inline password; `<password>`, `${VAR}` and `CHANGEME` are placeholders. Problems name the file and line, never the password. | pending (fix/owasp-ops) |
| `checks.mjs no-credential-vars` | The staging deploy read the kylevps SSH key from `vars.VPS_SSH_KEY`. GitHub masks secrets in run logs but prints variables as they are, and this repo is public, so every run log showed the private key. No workflow may read a variable whose name has KEY, TOKEN, SECRET, PASS or CREDENTIAL in it; credentials go in secrets. | pending (chore/drop-kylevps) |

## Regression tests instead

Bugs no static rule can catch, with the test that covers them.

| Bug | Test | Fix commit |
|---|---|---|
| Team types are one catalogue for every union, and the API lets only a super admin edit or delete one (acs-backend `routes/teamTypes.js`, `requireSuperAdmin`). The list's row menu (Edit, Retire) and the detail page's "Amend Record" showed for everyone, so a conference admin clicked into a 403. Both now show only when `hasPermission('*')`. No static rule can tell which button the API will refuse. | `src/app/team-types/teamTypesSuperAdminOnly.test.tsx` | pending (fix/rbac-ui-gates) |
| The role editor, the role permissions page (each switch, each category, Reset) and the user editor caught the error and showed a fixed text ("An unexpected error occurred", "Could not add teams.create"), so the API's refusal never reached the screen even once `rbac.ts` read it. They now show `error.message`. No static rule can tell a catch that should show the error from one that should not. | `src/app/roles/roleRefusalShown.test.tsx`, `src/components/UserModal.test.tsx` | pending (fix/admin-refusal-messages) |
| The release bot (`scripts/release-to-main.mjs`) turned auto-merge on, with `RELEASE_TOKEN`, for any open PR into `main` whose branch started with `release/`, a fork's included, so anyone's PR went to production on its own checks. It now adopts only a PR the token's user opened, from this repo, whose head is on `staging`. Which PR it may adopt depends on GitHub's answers at run time; the test runs the real script with `lint/release-bot/` playing git and gh. | `lint/release-to-main.test.mjs` | pending (fix/owasp-ops) |

## Adding a rule (do this with every bug fix)

1. Write the rule in `lint/rules.mjs`. Put the fix commit in `docs.url` and name the right
   helper or fix in the message.
2. Add it to the `rules` map at the bottom of that file. `ruleConfig` then turns it on.
3. If the fix created a helper, turn the rule off for the helper's file in `eslint.config.mjs`.
4. Add the before-fix code as `invalid` and the after-fix code as `valid` in
   `lint/rules.test.mjs`. Run `npm run test:guards`.
5. Run `npm run lint`. If old code still has the pattern, fix it, or run
   `npx eslint . --suppress-rule acs/<rule>` to list it in `eslint-suppressions.json`.
   Read the hits first; never suppress a rule wholesale without reading them.
6. Add a row to the register above.

A check ESLint can't express goes in the `CHECKS` table in `lint/checks.mjs`, with a
self-test in `lint/checks.test.mjs`.

If a bug can't be caught statically, say so in the PR and add a regression test instead,
listed under "Regression tests instead". A bug a person could see in the browser also gets
a test that fails before the fix and passes after.

## Old hits

`eslint-suppressions.json` lists the hits that existed when each rule landed. It only
shrinks. When you fix a suppressed hit, run `npx eslint . --prune-suppressions` so the count
goes down; until you do, `npm run lint` fails with "There are suppressions left that do not
occur anymore". Never add to the file to make a new hit pass. Fix the code.

None left. PR #10 removed the 31 `acs/api-base-from-config` hits, and
`acs/error-body-parsed-safely` had none.

`next build` lints through ESLint's API, which ignores this file, so the build skips lint
(`eslint.ignoreDuringBuilds` in `next.config.ts`). `npm run lint` is the lint gate.
