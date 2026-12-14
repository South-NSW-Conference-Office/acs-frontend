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

// The panel had seven copies of "does this permission list allow X?" and they
// disagreed: some counted 'all' as everything, only two knew that
// '<resource>.manage' covers the other verbs. Every copy re-spells the wildcard
// test, so that is what this flags. src/lib/permissions.ts is the one owner.
const FULL_ACCESS = "*";
const WILDCARDS = new Set([FULL_ACCESS, "all"]);

const literalString = (node) => {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral") return node.quasis.map((q) => q.value.cooked).join("${}");
  return null;
};

const isWildcard = (node) => {
  if (node?.type === "BinaryExpression" && node.operator === "+") return isWildcard(node.right);
  const text = literalString(node);
  return text !== null && (WILDCARDS.has(text) || text.endsWith(".*"));
};

export const permissionCheckViaGrants = {
  meta: {
    type: "problem",
    docs: doc("f7b11f9, pending (claude/one-permission-check)", "Permission checks go through grants() in src/lib/permissions.ts."),
    messages: {
      copy:
        "This re-implements the permission check. Use grants(permissions, 'resource.action') or hasFullAccess(permissions) from '@/lib/permissions', which match the API's checkPermission ('all', '<resource>.manage' and scoped grants included).",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee.type === "ChainExpression" ? node.callee.expression : node.callee;
        if (callee.type !== "MemberExpression") return;
        const name = propertyName(callee);
        if ((name === "includes" || name === "indexOf") && isWildcard(node.arguments[0])) {
          context.report({ node, messageId: "copy" });
        }
      },
      BinaryExpression(node) {
        if (!["==", "===", "!=", "!=="].includes(node.operator)) return;
        // 'all' alone is too common in filters (status !== 'all'); '*' is not.
        if ([node.left, node.right].some((side) => literalString(side) === FULL_ACCESS)) {
          context.report({ node, messageId: "copy" });
        }
      },
    };
  },
};

// Names that hold a permission key: `permission.key`, `key`, `perm`, `granted`, `rolePermission`...
const holdsPermissionKey = (node) => {
  const name =
    node.type === "Identifier" ? node.name : node.type === "MemberExpression" ? propertyName(node) : null;
  return typeof name === "string" && (/^(key|perm|granted)$/i.test(name) || /permission/i.test(name));
};

export const permissionKeyViaParser = {
  meta: {
    type: "problem",
    docs: doc("pending (claude/permission-key-without-dot)", "Permission names are read with parsePermissionKey() in src/lib/permissions.ts."),
    messages: {
      split:
        "Not every permission name has a dot: the API also sends bare names such as 'manage_service_types', and reading the action after '.' crashed the role permissions page (\"reading 'charAt'\"). Use parsePermissionKey(key) from '@/lib/permissions' and handle its 'named' kind.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee.type === "ChainExpression" ? node.callee.expression : node.callee;
        if (callee.type !== "MemberExpression" || propertyName(callee) !== "split") return;
        if (literalString(node.arguments[0]) !== ".") return;
        let target = callee.object.type === "ChainExpression" ? callee.object.expression : callee.object;
        // String(granted).split('.')
        if (target.type === "CallExpression" && target.callee.type === "Identifier" && target.callee.name === "String") {
          target = target.arguments[0] ?? target;
        }
        if (holdsPermissionKey(target)) context.report({ node, messageId: "split" });
      },
    };
  },
};

// Inside `if (!response.ok) ...`: is this node in the branch that runs when the request failed?
const inFailedBranch = (node) => {
  let child = node;
  for (let ancestor = node.parent; ancestor && !isFunction(ancestor); child = ancestor, ancestor = ancestor.parent) {
    if (ancestor.type === "IfStatement" && ancestor.consequent === child && isNotOk(ancestor.test)) return true;
  }
  return false;
};

const isFixedText = (node) => node?.type === "Literal" || node?.type === "TemplateLiteral";

export const refusalMessageShown = {
  meta: {
    type: "problem",
    docs: doc("pending (fix/admin-refusal-messages)", "When the API refuses a request, its message reaches the person, read with readErrorMessage."),
    messages: {
      fixed:
        "The API says why it refused (\"You cannot give permissions you do not hold: ...\", \"Role quota exceeded for ...\"), and a fixed text hides it: saving a role showed only \"Failed to update role\". Use `throw new Error(await readErrorMessage(response, 'Failed to ...'))` from '@/lib/errorMessage'.",
    },
    schema: [],
  },
  create(context) {
    return {
      ThrowStatement(node) {
        const thrown = node.argument;
        if (thrown?.type !== "NewExpression" || thrown.callee.type !== "Identifier" || thrown.callee.name !== "Error") return;
        if (isFixedText(thrown.arguments[0]) && inFailedBranch(node)) context.report({ node, messageId: "fixed" });
      },
    };
  },
};

export const fetchReplyChecked = {
  meta: {
    type: "problem",
    docs: doc("pending (fix/admin-refusal-messages)", "Every fetch reply is kept and its `ok` checked."),
    messages: {
      dropped:
        "This fetch's reply is thrown away, so a refusal (403/400) looks like success: the user editor reported a refused role change as saved. Keep the reply and check it: `const response = await fetch(...); if (!response.ok) throw new Error(await readErrorMessage(response, 'Failed to ...'));`.",
    },
    schema: [],
  },
  create(context) {
    const isFetch = (node) => node?.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "fetch";
    return {
      ExpressionStatement(node) {
        const value = node.expression.type === "AwaitExpression" ? node.expression.argument : node.expression;
        if (isFetch(value)) context.report({ node, messageId: "dropped" });
      },
    };
  },
};

// The invitation page asked GET /api/auth/check-verification-token/${token}. The API
// logged every request path, so each invitation token sat in its log and whoever read
// it set the invited admin's password. A secret goes in the request body.
const SECRET_NAME = /token|secret|password/i;
const namesSecret = (node) => {
  if (node.type === "Identifier") return SECRET_NAME.test(node.name);
  if (node.type === "MemberExpression") return SECRET_NAME.test(String(propertyName(node) ?? ""));
  return false;
};

export const secretNotInApiUrl = {
  meta: {
    type: "problem",
    docs: doc("pending (fix/owasp-auth)", "A secret travels in the request body, never in a fetch URL."),
    messages: {
      url: "`{{name}}` is put in the URL, and the API logs URLs: an invitation token reached the log this way. Send it in the body: `fetch(url, { method: 'POST', body: JSON.stringify({ token }) })`.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "fetch") return;
        const url = node.arguments[0];
        if (url?.type !== "TemplateLiteral") return;
        for (const expression of url.expressions) {
          if (namesSecret(expression)) {
            context.report({ node: expression, messageId: "url", data: { name: context.sourceCode.getText(expression) } });
          }
        }
      },
    };
  },
};

// A template fixes the scheme when its text before the first ${...} starts with
// a web address, an email, a call, or a path on this site.
const FIXED_SAFE_START = /^(https?:\/\/|mailto:|tel:|[/#?])/i;

// True when an href (or an iframe's src) can only be a URL the code chose the scheme of.
function isSafeUrlValue(node) {
  switch (node.type) {
    case "Literal":
      return true;
    case "TemplateLiteral":
      return node.expressions.length === 0 || FIXED_SAFE_START.test(node.quasis[0].value.cooked ?? "");
    case "Identifier":
      return node.name === "undefined";
    case "CallExpression":
      return node.callee.type === "Identifier" && node.callee.name === "safeUrl";
    case "ConditionalExpression":
      return isSafeUrlValue(node.consequent) && isSafeUrlValue(node.alternate);
    case "LogicalExpression":
      // A falsy left side of && ('' or null) carries no scheme.
      return (node.operator === "&&" || isSafeUrlValue(node.left)) && isSafeUrlValue(node.right);
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
      return isSafeUrlValue(node.expression);
    default:
      return false;
  }
}

export const linksUseSafeUrl = {
  meta: {
    type: "problem",
    docs: doc("pending (fix/owasp-links)", "An href, or an iframe src, built from data goes through safeUrl()."),
    messages: {
      useSafeUrl:
        "Wrap this {{attr}} in safeUrl() from src/lib/safeUrl.ts. It gives the URL back only when it opens a web page, an email, a call or a path in the panel, and undefined otherwise, so the page shows no link. A service website stored as \"javascript:...\" went straight into <a href={website}>; React 19 defused it, the public site's React 18 did not, and a click ran the stored script there (OWASP review 2026-12-14). A string, or a template whose fixed start sets the scheme (`tel:${phone}`, `/churches/${id}`), needs no wrapper.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier") return;
        const attr = node.name.name;
        const element = node.parent.name;
        const isIframeSrc = attr === "src" && element.type === "JSXIdentifier" && element.name === "iframe";
        if (attr !== "href" && !isIframeSrc) return;
        const value = node.value?.type === "JSXExpressionContainer" ? node.value.expression : node.value;
        if (!value || value.type === "JSXEmptyExpression" || isSafeUrlValue(value)) return;
        context.report({ node, messageId: "useSafeUrl", data: { attr } });
      },
    };
  },
};

const rules = {
  "api-base-from-config": apiBaseFromConfig,
  "error-body-parsed-safely": errorBodyParsedSafely,
  "search-params-in-suspense": searchParamsInSuspense,
  "permission-check-via-grants": permissionCheckViaGrants,
  "permission-key-via-parser": permissionKeyViaParser,
  "refusal-message-shown": refusalMessageShown,
  "fetch-reply-checked": fetchReplyChecked,
  "secret-not-in-api-url": secretNotInApiUrl,
  "links-use-safe-url": linksUseSafeUrl,
};

export const plugin = { meta: { name: "eslint-plugin-acs", version: "1.0.0" }, rules };

export const ruleConfig = Object.fromEntries(Object.keys(rules).map((name) => [`acs/${name}`, "error"]));
