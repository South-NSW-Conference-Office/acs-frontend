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

// Each job's name, line and `if:`, read from the two-space `jobs:` block these workflows use.
function jobsOf(text) {
  const lines = text.split(/\r?\n/);
  const jobs = [];
  let inJobs = false;
  lines.forEach((line, index) => {
    if (/^\S/.test(line)) inJobs = /^jobs:/.test(line);
    const job = inJobs && line.match(/^ {2}([\w-]+):/);
    if (job) jobs.push({ name: job[1], line: index + 1, condition: "" });
    const condition = inJobs && jobs.length > 0 && line.match(/^ {4}if:\s*(.*)$/);
    if (!condition) return;
    let text = condition[1];
    for (let next = index + 1; /^ {6,}\S/.test(lines[next] ?? ""); next++) text += ` ${lines[next].trim()}`;
    jobs.at(-1).condition = text.replace(/^[>|][-+]?\s*/, "");
  });
  return jobs;
}

// "Run workflow" starts a workflow from any branch, so a job that publishes or deploys production
// must check the branch itself: github.ref == 'refs/heads/main', joined to the rest by && only.
const MAIN_ONLY = "github.ref == 'refs/heads/main'";
function isMainOnly(condition) {
  let top = condition.replace(/^\$\{\{|\}\}$/g, "").replace(/\s+/g, " ").trim();
  while (/\([^()]*\)/.test(top)) top = top.replace(/\([^()]*\)/g, "x");
  return (top === MAIN_ONLY || top.startsWith(`${MAIN_ONLY} &&`)) && !top.includes("||");
}

const onBlock = (text) => text.match(/^on:.*(?:\r?\n(?:[ \t].*|[ \t]*(?=\r?\n)))*/m)?.[0] ?? "";
const publishesProduction = ({ name, text }) => name === "release.yml" || (name.includes("deploy") && /\bmain\b/.test(onBlock(text)));

function findProductionJobsOffMain(repoRoot) {
  return workflowFiles(repoRoot)
    .filter(publishesProduction)
    .flatMap(({ name, text }) =>
      jobsOf(text)
        .filter((job) => !isMainOnly(job.condition))
        .map((job) => `.github/workflows/${name}:${job.line} job ${job.name} runs from whatever branch "Run workflow" picks, and publishes or deploys production`),
    );
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

// A third-party action runs with the job's token and secrets, and its owner can move a tag to new
// code. Only GitHub's own actions may go by tag; every other one is pinned to a commit.
const GITHUB_OWNED = /^(actions|github)\//;
const PINNED = /@([0-9a-f]{40}|sha256:[0-9a-f]{64})$/;

function findUnpinnedActions(repoRoot) {
  return workflowFiles(repoRoot).flatMap(({ name, text }) =>
    [...text.matchAll(/^[ \t]*(?:-[ \t]*)?uses:[ \t]*['"]?([^\s'"#]+)/gm)]
      .filter(([, action]) => !action.startsWith("./") && !GITHUB_OWNED.test(action) && !PINNED.test(action))
      .map((hit) => `.github/workflows/${name}:${lineOf(text, hit.index)} runs ${hit[1]} by tag, so whoever moves the tag runs code with this job's token`),
  );
}

// Tracked files plus new ones git would add, so a check sees a file before its first commit.
function repoFiles(repoRoot) {
  const output = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: repoRoot, encoding: "utf8" });
  return [...new Set(output.split("\0"))].filter((file) => file && existsSync(path.join(repoRoot, file)));
}

// npm install resolves versions afresh and ignores package-lock.json; npm ci installs exactly the lock.
function findDockerfilesIgnoringLock(repoRoot) {
  const problems = [];
  for (const file of repoFiles(repoRoot).filter((name) => /(^|\/)Dockerfile[^/]*$|\.dockerfile$/i.test(name))) {
    let lockCopied = false;
    let inRun = false;
    readFileSync(path.join(repoRoot, file), "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        if (/^\s*COPY\s+(?:--\S+\s+)*(?:.*\bpackage-lock\.json\b|\.\/?\s)/i.test(line)) lockCopied = true;
        inRun = inRun || /^\s*RUN\s/i.test(line);
        if (inRun) {
          for (const command of line.split(/&&|\|\||;/)) {
            if (/\bnpm\s+(install|i|add|update)\b/.test(command) && !/\s(-g|--global)\b/.test(command)) {
              problems.push(`${file}:${index + 1} installs with npm install, which ignores package-lock.json, so the image gets versions nothing tested`);
            } else if (/\bnpm\s+ci\b/.test(command) && !lockCopied) {
              problems.push(`${file}:${index + 1} runs npm ci before package-lock.json is copied in`);
            }
          }
        }
        inRun = inRun && /\\\s*$/.test(line);
      });
  }
  return problems;
}

// A connection string with its password inline hands it to everyone who reads the repo, its
// history or an image built from it. A placeholder (<password>, ${MONGO_PASSWORD}, CHANGEME) is fine.
// Problems name the file and line only, never the password.
const INLINE_PASSWORD = /\b(mongodb(?:\+srv)?|postgres(?:ql)?|rediss?|amqps?|smtps?):\/\/[^\s:@/'"`]*:([^\s@/'"`]+)@/gi;
const PLACEHOLDER = /^(?:<[^<>]*>|\$\{?\w+\}?|\*+|change_?me)$/i;

function findInlinePasswords(repoRoot) {
  const problems = [];
  for (const file of repoFiles(repoRoot)) {
    const text = readFileSync(path.join(repoRoot, file), "utf8");
    if (text.includes("\0")) continue;
    for (const hit of text.matchAll(INLINE_PASSWORD)) {
      if (!PLACEHOLDER.test(hit[2])) problems.push(`${file}:${lineOf(text, hit.index)} holds the password of a ${hit[1]}:// address`);
    }
  }
  return problems;
}

// GitHub masks secrets in run logs but prints variables as they are, and this repo is public.
// The staging deploy read its server's SSH key from vars.VPS_SSH_KEY, so every run log showed it.
const CREDENTIAL_VAR = new RegExp(String.raw`\bvars\.([\w-]*(?:${CREDENTIAL_NAME.source})[\w-]*)`, "gi");

function findCredentialVars(repoRoot) {
  return workflowFiles(repoRoot).flatMap(({ name, text }) =>
    [...text.matchAll(CREDENTIAL_VAR)].map(
      (hit) => `.github/workflows/${name}:${lineOf(text, hit.index)} reads vars.${hit[1]}, and a variable is printed in the public run log`
    )
  );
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
  {
    name: "production-from-main",
    bug: '"Run workflow" on any branch published that branch as the production image, which snswserver pulls within 2 minutes.',
    fix: "start the job's if: with github.ref == 'refs/heads/main', joined to any other condition with &&",
    run: findProductionJobsOffMain,
  },
  {
    name: "actions-pinned",
    bug: "The staging deploy handed its SSH key to appleboy/ssh-action@v1.0.3, a tag its owner can move to new code.",
    fix: "pin the tag's full commit SHA and name the tag in a comment (uses: owner/action@<sha> # v1.2.3)",
    run: findUnpinnedActions,
  },
  {
    name: "dockerfile-uses-lock",
    bug: "The public site's Dockerfile copied only package.json and ran npm install, so production images got dependency versions nothing tested.",
    fix: "COPY package.json package-lock.json ./ and then RUN npm ci; npm install -g of a tool is fine",
    run: findDockerfilesIgnoringLock,
  },
  {
    name: "no-inline-passwords",
    bug: "A backend migration held the MongoDB Atlas user and password, in git and in every backend image.",
    fix: "read the address from the environment, and change the password: git history and built images keep it",
    run: findInlinePasswords,
  },
  {
    name: "no-credential-vars",
    bug: "The staging deploy read its server SSH key from a repository variable, which GitHub prints in plain text in every public run log.",
    fix: "keep a credential in a secret (secrets.NAME), which GitHub masks; a variable holds only plain settings",
    run: findCredentialVars,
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
