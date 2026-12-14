// Each check must fail on a folder that has its bug and pass on one without it.
// Run: npm run test:guards
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { CHECKS } from "./checks.mjs";

const runCheck = (name, repoRoot) => CHECKS.find((check) => check.name === name).run(repoRoot);

const folders = [];
afterEach(() => {
  while (folders.length) rmSync(folders.pop(), { recursive: true, force: true });
});

function makeRepo(files) {
  const root = mkdtempSync(path.join(tmpdir(), "acs-check-"));
  folders.push(root);
  execFileSync("git", ["init", "-q"], { cwd: root });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

describe("tests-tracked", () => {
  it("fails when .gitignore hides test files", () => {
    const root = makeRepo({ ".gitignore": "/node_modules\n*.test.*\n/test\n" });
    const problems = runCheck("tests-tracked", root);
    assert.ok(problems.some((problem) => problem.startsWith("src/lib/example.test.ts is ignored by .gitignore")), problems.join("\n"));
    assert.ok(problems.some((problem) => problem.startsWith("test/example.test.ts")), problems.join("\n"));
  });

  it("passes when .gitignore leaves test files alone", () => {
    const root = makeRepo({ ".gitignore": "/node_modules\n/.next/\n/coverage\n" });
    assert.deepEqual(runCheck("tests-tracked", root), []);
  });
});

describe("deploy-never-cancels", () => {
  const deploy = (cancel) => `concurrency:\n  group: deploy-production-\${{ github.ref }}\n  cancel-in-progress: ${cancel}\n`;

  it("fails when a deploy workflow cancels a running deploy", () => {
    const root = makeRepo({ ".github/workflows/docker-deploy-production.yml": deploy("true") });
    assert.deepEqual(runCheck("deploy-never-cancels", root), [
      ".github/workflows/docker-deploy-production.yml sets cancel-in-progress: true",
    ]);
  });

  it("passes when deploys wait, and leaves PR workflows alone", () => {
    const root = makeRepo({
      ".github/workflows/docker-deploy-production.yml": deploy("false"),
      ".github/workflows/guards.yml": "concurrency:\n  cancel-in-progress: true\n",
    });
    assert.deepEqual(runCheck("deploy-never-cancels", root), []);
  });
});

describe("ci-runner-safe", () => {
  const safe = [
    "permissions:",
    "  contents: read",
    "jobs:",
    "  tests:",
    "    runs-on: ${{ fromJSON(vars.CI_RUNNER || '\"ubuntu-latest\"') }}",
    "    steps:",
    "      - uses: actions/setup-node@v4",
    "        with:",
    "          cache: ${{ !vars.CI_RUNNER && 'npm' || '' }}",
    "      - env:",
    "          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
    "        run: npm test",
    "",
  ].join("\n");

  it("passes on a runner workflow with no secrets or write access", () => {
    const root = makeRepo({ ".github/workflows/test.yml": safe, ".github/workflows/guards.yml": safe });
    assert.deepEqual(runCheck("ci-runner-safe", root), []);
  });

  const unsafe = {
    "a secret": safe.replace("secrets.GITHUB_TOKEN", "secrets.DEPLOY_KEY"),
    "a secret by index": safe.replace("secrets.GITHUB_TOKEN", "secrets['RELEASE_TOKEN']"),
    "every secret": safe.replace("secrets.GITHUB_TOKEN", "toJSON(secrets)"),
    "secrets: inherit": safe.replace("    steps:\n", "    secrets: inherit\n    steps:\n"),
    "a key kept in a variable": safe.replace("secrets.GITHUB_TOKEN", "vars.VPS_SSH_KEY"),
    "a credential variable by index": safe.replace("secrets.GITHUB_TOKEN", "vars['DEPLOY_TOKEN']"),
    "every variable": safe.replace("secrets.GITHUB_TOKEN", "toJSON(vars)"),
    "a deploy environment": safe.replace("  tests:\n", "  tests:\n    environment: production\n"),
    "write permission": safe.replace("contents: read", "contents: read\n  issues: write"),
    "pull_request_target": `on:\n  pull_request_target:\n${safe}`,
    "the npm cache on morpheus": safe.replace("cache: ${{ !vars.CI_RUNNER && 'npm' || '' }}", "cache: npm"),
  };
  for (const [what, text] of Object.entries(unsafe)) {
    it(`fails when test.yml uses ${what}`, () => {
      const root = makeRepo({ ".github/workflows/test.yml": text });
      const problems = runCheck("ci-runner-safe", root);
      assert.equal(problems.length, 1, problems.join("\n"));
      assert.ok(problems[0].startsWith(".github/workflows/test.yml "), problems[0]);
    });
  }

  it("fails when another workflow names the runner", () => {
    const root = makeRepo({ ".github/workflows/red-alert.yml": "runs-on: ${{ fromJSON(vars.CI_RUNNER) }}\n" });
    assert.deepEqual(runCheck("ci-runner-safe", root), [
      ".github/workflows/red-alert.yml names the CI runner (vars.CI_RUNNER)",
    ]);
  });
});

describe("production-from-main", () => {
  const deploy = (guard) =>
    `on:\n  push:\n    branches: [main]\n  workflow_dispatch:\njobs:\n  build-and-push:\n${guard}    runs-on: ubuntu-latest\n  deploy:\n    if: >-\n      github.ref == 'refs/heads/main'\n      && (vars.HOST == 'gcp' || vars.HOST == 'both')\n    runs-on: ubuntu-latest\n`;
  const problems = (files) => runCheck("production-from-main", makeRepo(files));

  it("fails when a production deploy job runs from any branch", () => {
    assert.deepEqual(problems({ ".github/workflows/docker-deploy-production.yml": deploy("") }), [
      '.github/workflows/docker-deploy-production.yml:6 job build-and-push runs from whatever branch "Run workflow" picks, and publishes or deploys production',
    ]);
    assert.equal(problems({ ".github/workflows/docker-deploy-production.yml": deploy("    if: vars.HOST != 'gcp'\n") }).length, 1);
    assert.equal(problems({ ".github/workflows/release.yml": deploy("").replace("  push:\n    branches: [main]\n", "") }).length, 1);
  });

  it("fails when || lets the job run from another branch anyway", () => {
    const guard = "    if: github.ref == 'refs/heads/main' || github.event_name == 'workflow_dispatch'\n";
    assert.equal(problems({ ".github/workflows/docker-deploy-production.yml": deploy(guard) }).length, 1);
  });

  it("passes when every job is main-only, and leaves staging deploys alone", () => {
    const root = {
      ".github/workflows/docker-deploy-production.yml": deploy("    if: ${{ github.ref == 'refs/heads/main' && vars.HOST != 'gcp' }}\n"),
      ".github/workflows/docker-deploy-staging.yml": deploy("").replace("[main]", "[staging]"),
    };
    assert.deepEqual(problems(root), []);
  });
});

describe("actions-pinned", () => {
  const steps = (...actions) => `jobs:\n  deploy:\n    steps:\n${actions.map((action) => `      - uses: ${action}\n`).join("")}`;
  const problems = (text) => runCheck("actions-pinned", makeRepo({ ".github/workflows/docker-deploy-staging.yml": text }));

  it("fails on a third-party action used by tag", () => {
    assert.deepEqual(problems(steps("actions/checkout@v4", "appleboy/ssh-action@v1.0.3", "docker/login-action@v3")), [
      ".github/workflows/docker-deploy-staging.yml:5 runs appleboy/ssh-action@v1.0.3 by tag, so whoever moves the tag runs code with this job's token",
      ".github/workflows/docker-deploy-staging.yml:6 runs docker/login-action@v3 by tag, so whoever moves the tag runs code with this job's token",
    ]);
  });

  it("passes GitHub's own actions by tag, local actions, and third-party actions pinned to a commit", () => {
    const pinned = steps(
      "actions/checkout@v4",
      "github/codeql-action/init@v3",
      "./.github/actions/setup",
      "appleboy/ssh-action@029f5b4aeeeb58fdfe1410a5d17f967dacf36262 # v1.0.3",
      `docker://alpine@sha256:${"a".repeat(64)}`,
    );
    assert.deepEqual(problems(pinned), []);
  });
});

describe("dockerfile-uses-lock", () => {
  const problems = (text) => runCheck("dockerfile-uses-lock", makeRepo({ Dockerfile: `FROM node:20-bullseye-slim\nWORKDIR /app\n${text}` }));

  it("fails on npm install, or on npm ci before the lock file is copied", () => {
    assert.deepEqual(problems("COPY package.json ./\nRUN npm install --legacy-peer-deps\n"), [
      "Dockerfile:4 installs with npm install, which ignores package-lock.json, so the image gets versions nothing tested",
    ]);
    assert.equal(problems("COPY package.json ./\nRUN npm ci\n").length, 1);
    assert.equal(problems("COPY package.json package-lock.json ./\nRUN npm install -g npm@11 && \\\n    npm i --omit=dev\n").length, 1);
  });

  it("passes npm ci after the lock file is copied, and a global npm upgrade", () => {
    assert.deepEqual(problems("COPY package.json package-lock.json ./\nRUN npm install -g npm@11 && npm ci --omit=dev\n"), []);
    assert.deepEqual(problems("COPY package.json package-lock.json* ./\nRUN npm ci\n"), []);
    assert.deepEqual(problems("COPY . .\nRUN npm ci && npm run build\n"), []);
  });
});

describe("no-credential-vars", () => {
  const problems = (files) => runCheck("no-credential-vars", makeRepo(files));

  it("fails on a workflow that reads a key, token, secret or password from a variable", () => {
    const found = problems({
      ".github/workflows/deploy.yml": "jobs:\n  deploy:\n    steps:\n      - with:\n          host: ${{ vars.VPS_HOST }}\n          key: ${{ vars.VPS_SSH_KEY }}\n          token: ${{ vars.deploy_token }}\n",
    });
    assert.deepEqual(found, [
      ".github/workflows/deploy.yml:6 reads vars.VPS_SSH_KEY, and a variable is printed in the public run log",
      ".github/workflows/deploy.yml:7 reads vars.deploy_token, and a variable is printed in the public run log",
    ]);
  });

  it("passes plain settings and secrets", () => {
    const found = problems({
      ".github/workflows/deploy.yml": "jobs:\n  deploy:\n    runs-on: ${{ vars.CI_RUNNER }}\n    steps:\n      - with:\n          key: ${{ secrets.VPS_SSH_KEY }}\n",
    });
    assert.deepEqual(found, []);
  });
});

describe("no-inline-passwords", () => {
  const problems = (files) => runCheck("no-inline-passwords", makeRepo(files));
  // Built from parts, so this file holds no password itself.
  const address = (scheme, user, password, host) => `${scheme}://${user}:${password}@${host}`;

  it("fails on a connection string with its password inline, and never prints the password", () => {
    const found = problems({
      "migrations/x.js": `const MONGO_URI = process.env.MONGO_URI ||\n  '${address("mongodb+srv", "admin", "s3cretPass", "cluster0.example.net/db")}';\n`,
      "config/queue.js": `module.exports = { url: '${address("amqps", "worker", "hunter2", "mq.example.net")}' };\n`,
      "docs/cache.md": `REDIS_URL=${address("redis", "", "topsecret", "cache:6379")}\nDATABASE_URL=${address("postgresql", "app", "pw123", "db/app")}\n`,
    });
    assert.deepEqual(found, [
      "config/queue.js:1 holds the password of a amqps:// address",
      "docs/cache.md:1 holds the password of a redis:// address",
      "docs/cache.md:2 holds the password of a postgresql:// address",
      "migrations/x.js:2 holds the password of a mongodb+srv:// address",
    ]);
  });

  it("passes placeholders and addresses read from the environment", () => {
    const found = problems({
      "deploy/env.example": `MONGO_URI=${address("mongodb", "adminbem", "CHANGEME", "host:27017/db")}\nREDIS_URL=redis://cache:6379\n`,
      "README.md": `MONGO_URI=${address("mongodb", "acs_app", "<password>", "10.0.0.3:27017/db")}\n`,
      "src/lib/db.ts": "const uri = process.env.MONGO_URI;\nconst built = `mongodb://${user}:${password}@db`;\n",
    });
    assert.deepEqual(found, []);
  });
});
