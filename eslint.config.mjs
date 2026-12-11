import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { plugin as acs, ruleConfig as acsRules } from "./lint/rules.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@next/next/no-img-element': 'warn',
      '@typescript-eslint/no-unused-vars': 'warn',
    },
  },
  // Bug rules (lint/BUG-RULES.md). Old hits are listed in eslint-suppressions.json.
  {
    files: ["**/*.{js,jsx,mjs,ts,tsx}"],
    plugins: { acs },
    rules: acsRules,
  },
  // config.ts is the one place that reads the API base URL; tests set it to test config.ts.
  {
    files: ["src/lib/config.ts", "**/*.test.{ts,tsx}"],
    rules: { "acs/api-base-from-config": "off" },
  },
  // permissions.ts is the one place that spells out the wildcard rules and reads permission names.
  {
    files: ["src/lib/permissions.ts"],
    rules: { "acs/permission-check-via-grants": "off", "acs/permission-key-via-parser": "off" },
  },
  // So far only the user, role and team-member screens show the API's refusal message.
  // Widen this list as other screens switch to readErrorMessage.
  {
    files: ["**/*.{js,jsx,mjs,ts,tsx}"],
    ignores: [
      "src/lib/rbac.ts",
      "src/lib/teams.ts",
      "src/components/UserModal.tsx",
      "src/components/RoleModal.tsx",
      "src/components/teams/**",
      "src/app/users/**",
      "src/app/roles/**",
      "src/app/teams/**",
      "src/app/settings/role-limits/**",
    ],
    rules: { "acs/refusal-message-shown": "off" },
  },
  // Logging out clears the session whatever the API answers, so its reply is not read.
  {
    files: ["src/lib/auth.ts"],
    rules: { "acs/fetch-reply-checked": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "coverage/**",
  ]),
]);

export default eslintConfig;
