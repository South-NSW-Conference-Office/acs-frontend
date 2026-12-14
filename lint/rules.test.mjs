// Each rule's before-fix code (from its fix commit) must fail and its after-fix code
// must pass. Run: npm run test:guards
import { describe, it } from "node:test";
import { RuleTester } from "eslint";
import tsParser from "@typescript-eslint/parser";
import { plugin } from "./rules.mjs";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
  languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
});

tester.run("api-base-from-config", plugin.rules["api-base-from-config"], {
  valid: [
    `import { API_BASE_URL } from '@/lib/config';
     const response = await fetch(\`\${API_BASE_URL}/api/auth/signin\`, { method: 'POST' });`,
    "const mode = process.env.NODE_ENV;",
  ],
  invalid: [
    // src/lib/auth.ts before PR #10: unset, the URL became "/undefined/api/auth/signin".
    {
      code: `const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL;
             fetch(\`\${API_BASE_URL}/api/auth/signin\`);`,
      errors: [{ messageId: "direct" }],
    },
    // src/lib/config.ts before 4feb4ed: a second fallback, on the wrong port.
    {
      code: "export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:5001';",
      errors: [{ messageId: "direct" }],
    },
    {
      code: "fetch(`${process.env['NEXT_PUBLIC_API_BASE_URL']}/api/users`);",
      errors: [{ messageId: "direct" }],
    },
  ],
});

tester.run("error-body-parsed-safely", plugin.rules["error-body-parsed-safely"], {
  valid: [
    // The shared helper, src/lib/errorMessage.ts.
    `async function create(response: Response) {
       if (!response.ok) {
         throw new Error(await readErrorMessage(response, 'Failed to create team'));
       }
       return response.json();
     }`,
    // src/lib/teamImageService.ts after 4feb4ed.
    `async function upload(response: Response) {
       if (!response.ok) {
         const errorData = await response.json().catch(() => null);
         throw new Error(errorData?.message || \`HTTP \${response.status}: \${response.statusText}\`);
       }
       return await response.json();
     }`,
    `async function read(response: Response) {
       if (!response.ok) {
         try { const body = await response.json(); return body.message; } catch { return null; }
       }
     }`,
  ],
  invalid: [
    // src/lib/teamImageService.ts before 4feb4ed.
    {
      code: `async function upload(response: Response) {
               if (!response.ok) {
                 const errorData = await response.json();
                 throw new Error(errorData.message || \`HTTP \${response.status}: \${response.statusText}\`);
               }
               return await response.json();
             }`,
      errors: [{ messageId: "unsafe" }],
    },
    {
      code: "async function f(res: Response) { if (!res.ok) throw new Error((await res.json()).message); }",
      errors: [{ messageId: "unsafe" }],
    },
  ],
});

tester.run("search-params-in-suspense", plugin.rules["search-params-in-suspense"], {
  valid: [
    // src/app/teams/page.tsx after 69ec86f.
    {
      filename: "src/app/teams/page.tsx",
      code: `'use client';
             import { Suspense } from 'react';
             import { useSearchParams } from 'next/navigation';
             function TeamsPageContent() {
               const searchParams = useSearchParams();
               return <div>{searchParams?.get('teamType')}</div>;
             }
             export default function TeamsPage() {
               return <Suspense fallback={<div />}><TeamsPageContent /></Suspense>;
             }`,
    },
    {
      filename: "src/components/TeamFilter.tsx",
      code: "export default function TeamFilter() { const params = useSearchParams(); return null; }",
    },
  ],
  invalid: [
    // src/app/teams/page.tsx before 69ec86f.
    {
      filename: "src/app/teams/page.tsx",
      code: `'use client';
             import { useSearchParams } from 'next/navigation';
             export default function TeamsPage() {
               const searchParams = useSearchParams();
               return <div>{searchParams?.get('teamType')}</div>;
             }`,
      errors: [{ messageId: "direct" }],
    },
    {
      filename: "src/app/settings/page.tsx",
      code: `const SettingsPage = () => { const params = useSearchParams(); return null; };
             export default SettingsPage;`,
      errors: [{ messageId: "direct" }],
    },
  ],
});

tester.run("permission-check-via-grants", plugin.rules["permission-check-via-grants"], {
  valid: [
    "import { grants } from '@/lib/permissions'; const ok = grants(permissions, 'services.create');",
    "const full = hasFullAccess(user.permissions);",
    // Membership in a list being edited is not a permission check.
    "const enabled = rolePermissions.includes(permission);",
    // Filters use 'all' all the time.
    "if (standingFilter !== 'all') return false;",
    "const status = statusFilter !== 'all' ? statusFilter : undefined;",
  ],
  invalid: [
    // src/lib/auth.ts and the permission context before f7b11f9's follow-up
    {
      code: "if (userPermissions.includes('*') || userPermissions.includes('all')) return true;",
      errors: [{ messageId: "copy" }, { messageId: "copy" }],
    },
    { code: "if (permissions.includes(`${resource}.*`)) return true;", errors: [{ messageId: "copy" }] },
    // src/config/menuConfig.ts and the service-types page
    {
      code: "const ok = context.permissions.includes('*') || context.permissions.includes('manage_service_types');",
      errors: [{ messageId: "copy" }],
    },
    { code: "const ok = permissions?.includes('manage_service_types') || permissions?.includes('*');", errors: [{ messageId: "copy" }] },
    // Other spellings of the same copy.
    { code: "const isAdmin = perms.indexOf('*') !== -1;", errors: [{ messageId: "copy" }] },
    { code: "const isAdmin = perms.some((p) => p === '*');", errors: [{ messageId: "copy" }] },
    { code: "const ok = perms.includes(resource + '.*') || perms.includes(`users.*`);", errors: [{ messageId: "copy" }, { messageId: "copy" }] },
  ],
});

tester.run("permission-key-via-parser", plugin.rules["permission-key-via-parser"], {
  valid: [
    "import { parsePermissionKey } from '@/lib/permissions'; const parsed = parsePermissionKey(permission.key);",
    // A JWT is split on dots too; it is not a permission.
    "const tokenParts = token.split('.');",
    "const parts = permission.key.split(':');",
    "const [host] = window.location.hostname.split('.');",
  ],
  invalid: [
    // src/components/PermissionSwitch.tsx and PermissionCategory.tsx before the fix:
    // 'manage_service_types' has no dot, so the action was undefined and .charAt threw.
    { code: "const [, action] = key.split('.');", errors: [{ messageId: "split" }] },
    { code: "const [resource, ] = permission.key.split('.');", errors: [{ messageId: "split" }] },
    { code: "const [, actionWithScope] = permission.key.split('.');", errors: [{ messageId: "split" }] },
    { code: "const [r] = String(granted).split('.');", errors: [{ messageId: "split" }] },
    { code: "const parts = rolePermission?.split('.');", errors: [{ messageId: "split" }] },
  ],
});

tester.run("refusal-message-shown", plugin.rules["refusal-message-shown"], {
  valid: [
    // src/lib/rbac.ts after fix/admin-refusal-messages.
    `async function updateRole(response: Response) {
       if (!response.ok) {
         throw new Error(await readErrorMessage(response, 'Failed to update role'));
       }
       return response.json();
     }`,
    // A 404 that is an empty list, not a refusal.
    `async function getRoles(response: Response) {
       if (!response.ok) {
         if (response.status === 404) return [];
         throw new Error(await readErrorMessage(response, 'Failed to fetch roles'));
       }
     }`,
    // Not a failed reply.
    "function check(name: string) { if (!name) throw new Error('Name is required'); }",
    "async function f(response: Response) { if (!response.ok) { const fail = () => { throw new Error('later'); }; fail(); } }",
  ],
  invalid: [
    // src/lib/rbac.ts updateRole before fix/admin-refusal-messages.
    {
      code: `async function updateRole(response: Response) {
               if (!response.ok) {
                 throw new Error('Failed to update role');
               }
               return response.json();
             }`,
      errors: [{ messageId: "fixed" }],
    },
    // src/lib/rbac.ts getUserById before: a fixed text per status.
    {
      code: `async function getUser(response: Response) {
               if (!response.ok) {
                 if (response.status === 403) {
                   throw new Error('You do not have permission to access this user');
                 }
                 throw new Error(\`Failed to fetch user: \${response.statusText}\`);
               }
             }`,
      errors: [{ messageId: "fixed" }, { messageId: "fixed" }],
    },
    // src/app/settings/role-limits/page.tsx before.
    {
      code: "async function f(response: Response) { if (!response.ok) throw new Error('Failed to fetch role limits'); }",
      errors: [{ messageId: "fixed" }],
    },
  ],
});

tester.run("fetch-reply-checked", plugin.rules["fetch-reply-checked"], {
  valid: [
    // src/components/UserModal.tsx after fix/admin-refusal-messages.
    `async function giveRole(url: string) {
       const assigned = await fetch(url, { method: 'POST' });
       if (!assigned.ok) throw new Error(await readErrorMessage(assigned, 'Failed to give a role'));
     }`,
    "async function f(url: string) { return fetch(url); }",
    "async function f(url: string) { const response = await fetch(url); return response.ok; }",
  ],
  invalid: [
    // src/components/UserModal.tsx before: POST/DELETE /api/users/:id/roles, reply dropped.
    {
      code: `async function giveRole(url: string) {
               await fetch(url, { method: 'POST' });
             }`,
      errors: [{ messageId: "dropped" }],
    },
    {
      code: "function f(url: string) { fetch(url, { method: 'DELETE' }); }",
      errors: [{ messageId: "dropped" }],
    },
  ],
});

tester.run("secret-not-in-api-url", plugin.rules["secret-not-in-api-url"], {
  valid: [
    // src/app/verify-email/page.tsx after fix/owasp-auth.
    "fetch(`${API_BASE_URL}/api/auth/check-verification-token`, { method: 'POST', body: JSON.stringify({ token }) });",
    "fetch(`${API_BASE_URL}/api/users/${userId}/roles`);",
    "fetch(`${API_BASE_URL}/api/teams/${team.id}`);",
  ],
  invalid: [
    // src/app/verify-email/page.tsx before: the invitation token in the path.
    {
      code: "fetch(`${API_BASE_URL}/api/auth/check-verification-token/${verificationToken}`, { method: 'GET' });",
      errors: [{ messageId: "url" }],
    },
    {
      code: "fetch(`${API_BASE_URL}/api/auth/reset?token=${params.resetToken}`);",
      errors: [{ messageId: "url" }],
    },
  ],
});

tester.run("links-use-safe-url", plugin.rules["links-use-safe-url"], {
  valid: [
    // src/app/services/[id]/page.tsx after fix/owasp-links.
    `const A = ({ service }) => <a href={safeUrl(service.contactInfo.website)} target="_blank">{service.contactInfo.website}</a>;`,
    "const A = ({ mapSrc }) => <iframe src={safeUrl(mapSrc)} title='Map' />;",
    "const A = ({ c }) => <><a href={`mailto:${c.email}`}>{c.email}</a><a href={`tel:${c.phone}`}>{c.phone}</a></>;",
    "const A = ({ id }) => <a href={`/churches/${id}`}>Open</a>;",
    "const A = () => <a href='/dashboard'>Home</a>;",
    "const A = ({ href }) => <Link href={safeUrl(href) ?? '#'}>Open</Link>;",
    "const A = ({ url }) => <a href={url && safeUrl(url)}>Open</a>;",
    "const A = ({ img }) => <img src={img.url} alt='' />;",
  ],
  invalid: [
    // src/app/services/[id]/page.tsx before: a stored "javascript:..." website became the href.
    {
      code: `const A = ({ service }) => <a href={service.contactInfo.website} target="_blank">{service.contactInfo.website}</a>;`,
      errors: [{ messageId: "useSafeUrl" }],
    },
    { code: "const A = ({ href }) => <Link href={href}>Open</Link>;", errors: [{ messageId: "useSafeUrl" }] },
    { code: "const A = ({ mapSrc }) => <iframe src={mapSrc} title='Map' />;", errors: [{ messageId: "useSafeUrl" }] },
    { code: "const A = ({ base }) => <a href={`${base}/x`}>Open</a>;", errors: [{ messageId: "useSafeUrl" }] },
    { code: "const A = ({ url }) => <a href={url ?? '#'}>Open</a>;", errors: [{ messageId: "useSafeUrl" }] },
  ],
});
