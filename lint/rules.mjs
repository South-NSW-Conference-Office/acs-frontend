// ESLint plugin "acs": every rule stops a bug we already shipped and fixed.
// The register (which bug, which fix) is lint/BUG-RULES.md.

const doc = (commit, description) => ({ description, url: `fix: ${commit}` });

const isProcessEnv = (node) =>
  node?.type === "MemberExpression" &&
  node.object.type === "Identifier" &&
  node.object.name === "process" &&
  !node.computed &&
  node.property.name === "env";

const propertyName = (member) => {
  if (!member.computed && member.property.type === "Identifier") return member.property.name;
  if (member.property.type === "Literal") return member.property.value;
  return null;
};

const isFunction = (node) =>
  node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression";

export const apiBaseFromConfig = {
  meta: {
    type: "problem",
    docs: doc("4feb4ed, cc930ae (PR #10)", "The API base URL is read once, in src/lib/config.ts."),
    messages: {
      direct:
        "Import { API_BASE_URL } from '@/lib/config' instead of reading process.env.NEXT_PUBLIC_API_BASE_URL. Read here, an unset value sends every request to '/undefined/api/...' (\"Login failed (404)\").",
    },
    schema: [],
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (isProcessEnv(node.object) && propertyName(node) === "NEXT_PUBLIC_API_BASE_URL") {
          context.report({ node, messageId: "direct" });
        }
      },
    };
  },
};

const isNotOk = (test) =>
  test.type === "UnaryExpression" &&
  test.operator === "!" &&
  test.argument.type === "MemberExpression" &&
  propertyName(test.argument) === "ok";

export const errorBodyParsedSafely = {
  meta: {
    type: "problem",
    docs: doc("4feb4ed, 60e216b", "A failed response's error message is read with readErrorMessage from src/lib/errorMessage.ts."),
    messages: {
      unsafe:
        "This runs when the request failed, and an error body can be HTML or empty (401/403/413/502), so .json() throws \"Unexpected token <\" and hides the real error. Use `throw new Error(await readErrorMessage(response, 'Failed to ...'))` from '@/lib/errorMessage'; it reads the API's message and falls back to your text plus the status.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression" || propertyName(callee) !== "json" || node.arguments.length) return;
        const parent = node.parent;
        if (parent.type === "MemberExpression" && parent.object === node && propertyName(parent) === "catch") return;
        let child = node;
        for (let ancestor = node.parent; ancestor && !isFunction(ancestor); child = ancestor, ancestor = ancestor.parent) {
          if (ancestor.type === "TryStatement" && ancestor.block === child && ancestor.handler) return;
          if (ancestor.type === "IfStatement" && ancestor.consequent === child && isNotOk(ancestor.test)) {
            context.report({ node, messageId: "unsafe" });
            return;
          }
        }
      },
    };
  },
};

const PAGE_FILE = /[\\/]app[\\/](?:.*[\\/])?page\.[jt]sx?$/;

export const searchParamsInSuspense = {
  meta: {
    type: "problem",
    docs: doc("69ec86f", "A page calls useSearchParams() only inside a component wrapped in <Suspense>."),
    messages: {
      direct:
        "useSearchParams() in a page's default export fails the build (\"useSearchParams() should be wrapped in a suspense boundary\"). Move the body into a <Name>Content component and have the default export return <Suspense><NameContent /></Suspense> (see src/app/teams/page.tsx).",
    },
    schema: [],
  },
  create(context) {
    if (!PAGE_FILE.test(context.filename)) return {};
    const functionsByName = new Map();
    const calls = [];
    let defaultExport = null;
    const nearestFunction = (node) => {
      let current = node.parent;
      while (current && !isFunction(current)) current = current.parent;
      return current;
    };
    return {
      FunctionDeclaration(node) {
        if (node.id) functionsByName.set(node.id.name, node);
      },
      VariableDeclarator(node) {
        if (node.id.type === "Identifier" && node.init && isFunction(node.init)) functionsByName.set(node.id.name, node.init);
      },
      ExportDefaultDeclaration(node) {
        defaultExport = node.declaration;
      },
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "useSearchParams") calls.push(node);
      },
      "Program:exit"() {
        const component = defaultExport?.type === "Identifier" ? functionsByName.get(defaultExport.name) : defaultExport;
        if (!component || !isFunction(component)) return;
        for (const call of calls) {
          if (nearestFunction(call) === component) context.report({ node: call, messageId: "direct" });
        }
      },
    };
  },
};

const rules = {
  "api-base-from-config": apiBaseFromConfig,
  "error-body-parsed-safely": errorBodyParsedSafely,
  "search-params-in-suspense": searchParamsInSuspense,
};

export const plugin = { meta: { name: "eslint-plugin-acs", version: "1.0.0" }, rules };

export const ruleConfig = Object.fromEntries(Object.keys(rules).map((name) => [`acs/${name}`, "error"]));
