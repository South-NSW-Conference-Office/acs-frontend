// Checks ESLint can't express. Each one stops a bug we shipped (lint/BUG-RULES.md).
// `node lint/checks.mjs` runs them all, `node lint/checks.mjs <name>...` runs some.
// run(repoRoot) returns the problems it found; an empty list means it passed.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// One path for each place this repo keeps tests, or might.
const SAMPLE_TEST_PATHS = [
  "src/lib/example.test.ts",
  "src/components/Example.test.tsx",
  "src/lib/example.spec.ts",
  "src/__tests__/example.ts",
  "__tests__/example.test.ts",
  "test/example.test.ts",
  "tests/example.test.ts",
  "lint/example.test.mjs",
];

function findIgnoredTestPaths(repoRoot) {
  // --no-index checks the patterns even for a file git already tracks.
  try {
    const output = execFileSync("git", ["check-ignore", "--no-index", "--verbose", "--stdin"], {
      cwd: repoRoot,
      input: SAMPLE_TEST_PATHS.join("\n"),
      encoding: "utf8",
    });
    return output
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [source, file] = line.split("\t");
        return `${file} is ignored by ${source}`;
      });
  } catch (error) {
    if (error.status === 1) return [];
    throw error;
  }
}

const workflowFiles = (repoRoot) => {
  const dir = path.join(repoRoot, ".github", "workflows");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => ({ name, text: readFileSync(path.join(dir, name), "utf8") }));
};

function findCancellingDeploys(repoRoot) {
  return workflowFiles(repoRoot)
    .filter(({ name, text }) => name.includes("deploy") && /cancel-in-progress:\s*true\b/.test(text))
    .map(({ name }) => `.github/workflows/${name} sets cancel-in-progress: true`);
}

const RUNNER_WORKFLOWS = ["guards.yml", "test.yml"];
// Deploy workflows may run on their own self-hosted runners; only the CI runner (PR code) is limited.
const NAMES_RUNNER = /vars\.CI_RUNNER|morpheus-ci/;
// A workflow reads secrets and variables only inside ${{ }}, in any syntax: secrets.X, secrets['X'], toJSON(secrets).
const inExpression = (pattern) => new RegExp(String.raw`\$\{\{(?:(?!\}\})[\s\S])*?` + pattern.source + String.raw`[\s\S]*?\}\}`, "i");
const CREDENTIAL_NAME = /KEY|TOKEN|SECRET|PASS|CREDENTIAL/;
const RUNNER_FORBIDDEN = [
  [inExpression(/\bsecrets\b(?!\.GITHUB_TOKEN\b)/), "uses a secret"],
  [/^\s*secrets:/m, "hands secrets to another workflow"],
  [
    inExpression(new RegExp(String.raw`\bvars\b(?!\.(?![\w-]*(?:${CREDENTIAL_NAME.source}))[\w-]+\b)`)),
    "reads a variable that may hold a credential (only vars.<NAME> with no KEY, TOKEN, SECRET, PASS or CREDENTIAL in the name may be read)",
  ],
  [/^\s*environment:/m, "uses a deploy environment"],
  [/pull_request_target/, "runs on pull_request_target, which hands PR code a write token"],
  [/:\s*write\b/, "asks for write permission"],
  [/^\s*cache:\s*['"]?npm\b/m, "turns on GitHub's npm cache on morpheus too, where it never downloads and stalls the job for 10 minutes"],
];

function findUnsafeRunnerWorkflows(repoRoot) {
  const problems = [];
  for (const { name, text } of workflowFiles(repoRoot)) {
    const file = `.github/workflows/${name}`;
    if (!RUNNER_WORKFLOWS.includes(name)) {
      const hit = text.match(NAMES_RUNNER);
      if (hit) problems.push(`${file} names the CI runner (${hit[0]})`);
      continue;
    }
    for (const [pattern, problem] of RUNNER_FORBIDDEN) {
      const hit = text.match(pattern);
      if (hit) problems.push(`${file} ${problem} (${hit[0].trim()})`);
    }
  }
  return problems;
}

export const CHECKS = [
  {
    name: "tests-tracked",
    bug: ".gitignore listed *.test.* and test folders, so test files never reached git or CI.",
    fix: "remove the pattern from .gitignore; test files belong in git",
    run: findIgnoredTestPaths,
  },
  {
    name: "deploy-never-cancels",
    bug: "A deploy workflow set cancel-in-progress: true, so a second merge cancelled a running deploy halfway.",
    fix: "set cancel-in-progress: false, so the next deploy waits for the running one",
    run: findCancellingDeploys,
  },
  {
    name: "ci-runner-safe",
    bug: "guards.yml and test.yml can run on the morpheus runner (CI_RUNNER), which runs PR code next to other work.",
    fix: "keep secrets (in any syntax), credential variables, deploy environments and write permissions out of guards.yml and test.yml, use cache: ${{ !vars.CI_RUNNER && 'npm' || '' }}, and name the runner in no other workflow",
    run: findUnsafeRunnerWorkflows,
  },
];

function main(names) {
  const unknown = names.filter((name) => !CHECKS.some((check) => check.name === name));
  if (unknown.length) {
    console.error(`Unknown check: ${unknown.join(", ")}. Checks: ${CHECKS.map((check) => check.name).join(", ")}.`);
    process.exit(2);
  }
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const picked = CHECKS.filter((check) => !names.length || names.includes(check.name));
  let failures = 0;
  for (const check of picked) {
    for (const problem of check.run(repoRoot)) {
      console.error(`${check.name}: ${problem}. Fix: ${check.fix}.`);
      failures++;
    }
  }
  if (failures) process.exit(1);
  console.log(`Checks passed: ${picked.map((check) => check.name).join(", ")}.`);
}

const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(realpathSync(process.argv[1]), realpathSync(fileURLToPath(import.meta.url)))) {
  main(process.argv.slice(2));
}
