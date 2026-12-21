#!/usr/bin/env node
/**
 * Tests for package-command detection and the ask/block precedence rules.
 *
 * Run: node --test claude/hooks/damage-control/shared.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { isPackageCommand, extractPackages, normalizePackageName } from "./shared.ts";

const HOOK = join(dirname(fileURLToPath(import.meta.url)), "bash-tool-damage-control.ts");

// The command that started all this: a trusted runner behind `timeout`, in a
// chain of unrelated segments.
const REAL_WORLD =
  "cd layers/experiments && pnpm run dev:prepare >/dev/null 2>&1 && cd playground " +
  '&& timeout 300 npx vue-tsc -b --noEmit 2>&1 | grep -v "^npm warn" | head -20; ' +
  'echo "exit: ${PIPESTATUS[0]}"';

await test("finds invocations behind wrappers", () => {
  const cases: [string, string[]][] = [
    ["npx vue-tsc -b", ["vue-tsc"]],
    ["timeout 300 npx vue-tsc -b --noEmit", ["vue-tsc"]],
    ["timeout -k 5 300 npx vue-tsc", ["vue-tsc"]],
    ["nice -n 10 npx vue-tsc", ["vue-tsc"]],
    ["env FOO=1 npx vue-tsc", ["vue-tsc"]],
    ["sudo -u root npx vue-tsc", ["vue-tsc"]],
    ["npx vue-tsc 2>&1 | grep -v warn", ["vue-tsc"]],
    ["xargs npx vue-tsc", ["vue-tsc"]],
    [REAL_WORLD, ["vue-tsc"]],
  ];
  for (const [cmd, expected] of cases) {
    assert.equal(isPackageCommand(cmd), true, cmd);
    assert.deepEqual(extractPackages(cmd), expected, cmd);
  }
});

await test("finds dlx runners", () => {
  const cases: [string, string[]][] = [
    ["pnpm dlx prettier --write .", ["prettier"]],
    ["vp dlx nuxi init", ["nuxi"]],
    ["yarn dlx @scope/pkg@1.2.3", ["@scope/pkg"]],
    ["sudo pnpm dlx create-vue my-app", ["create-vue"]],
  ];
  for (const [cmd, expected] of cases) {
    assert.equal(isPackageCommand(cmd), true, cmd);
    assert.deepEqual(extractPackages(cmd), expected, cmd);
  }
});

await test("plain installs are not checked", () => {
  const cmds = [
    "npm install lodash",
    "sudo npm i -D vitest",
    "pnpm add @scope/pkg@1.2.3",
    "vp add -D vitest happy-dom",
    "pip3 install requests==2.31.0",
    "go install golang.org/x/tools/gopls@latest",
    "vp install",
    "pnpm install --frozen-lockfile",
  ];
  for (const cmd of cmds) {
    assert.equal(isPackageCommand(cmd), false, cmd);
    assert.deepEqual(extractPackages(cmd), [], cmd);
  }
});

await test("prose mentioning a runner is not an invocation", () => {
  // The head must sit at the front of a segment, behind wrappers only, so a
  // mention in the middle of a message no longer matches.
  assert.equal(isPackageCommand('git commit -m "ran npx foo"'), false);
  assert.deepEqual(extractPackages('git commit -m "ran npx foo"'), []);
  assert.equal(isPackageCommand("grep -r 'npx evil' ."), false);
  assert.equal(isPackageCommand("the npx runner downloads the package first"), false);
});

await test("heredoc bodies are data, not commands", () => {
  const doc = [
    "cat > notes.md <<'EOF'",
    "npx some-unknown-package-xyz is what the doc mentions",
    "pnpm dlx another-unknown-package is mentioned too",
    "EOF",
  ].join("\n");
  assert.equal(isPackageCommand(doc), false, doc);
  assert.deepEqual(extractPackages(doc), [], doc);

  // A real runner after the heredoc still registers.
  assert.deepEqual(extractPackages(doc + "\nnpx left-pad"), ["left-pad"]);
});

await test("non-package commands are left alone", () => {
  for (const cmd of ["pnpm run dev:prepare", "npm run build && npm test", "ls -la"]) {
    assert.equal(isPackageCommand(cmd), false, cmd);
  }
});

await test("normalizePackageName strips versions and extras", () => {
  assert.equal(normalizePackageName("lodash@4.17.21"), "lodash");
  assert.equal(normalizePackageName("@nuxt/kit@3.0.0"), "@nuxt/kit");
  assert.equal(normalizePackageName("requests[security]"), "requests");
});

// ---------------------------------------------------------------------------
// End to end, against the real patterns.json
// ---------------------------------------------------------------------------

function runHook(command: string): "allow" | "ask" | "block" {
  try {
    const out = execFileSync("node", [HOOK], {
      input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }),
      encoding: "utf-8",
    });
    return out.includes('"ask"') ? "ask" : "allow";
  } catch {
    return "block";
  }
}

await test("e2e: trusted packages do not prompt", () => {
  assert.equal(runHook(REAL_WORLD), "allow");
  assert.equal(runHook("timeout 300 npx vue-tsc -b --noEmit"), "allow");
  assert.equal(runHook("npx prettier --write ."), "allow");
  assert.equal(runHook("npm install eslint"), "allow");
});

await test("e2e: unknown packages still prompt", () => {
  assert.equal(runHook("npx some-unknown-package-xyz"), "ask");
  assert.equal(runHook("timeout 300 npx some-unknown-package-xyz"), "ask");
  assert.equal(runHook("pnpm dlx some-unknown-package-xyz"), "ask");
});

await test("e2e: plain installs never prompt", () => {
  assert.equal(runHook("pnpm add -D some-unknown-package-xyz"), "allow");
  assert.equal(runHook("yarn install left-pad"), "allow");
});

await test("e2e: quoted prose about runners does not prompt", () => {
  assert.equal(runHook("grep -r 'npx evil' ."), "allow");
  assert.equal(runHook('git commit -m "ran npx foo"'), "allow");
});

await test("e2e: a trusted package cannot smuggle a blocked command past the firewall", () => {
  // Regression: the trusted-package check used to return early, skipping every
  // block pattern and path check that followed it.
  assert.equal(runHook("npm install eslint && rm -rf /home/lukas/notes"), "block");
  assert.equal(runHook("npx vue-tsc; sudo rm -rf /"), "block");
  assert.equal(runHook("npm install eslint && echo x > pnpm-lock.yaml"), "block");
  assert.equal(runHook("npx vue-tsc && cat ~/.ssh/id_rsa"), "block");
});

await test("e2e: .env reads allow, modifications ask", () => {
  assert.equal(runHook("cat .env"), "allow");
  assert.equal(runHook("grep -rn API_KEY .env.local"), "allow");
  assert.equal(runHook("echo SECRET=x > .env"), "ask");
  assert.equal(runHook("sed -i 's/a/b/' .env"), "ask");
  assert.equal(runHook("sed -i 's|a|b|' .env"), "ask");
  assert.equal(runHook("rm .env.production"), "ask");
  // .env.example is allowlisted, not a secret file
  assert.equal(runHook("sed -i 's/a/b/' hub/.env.example"), "allow");
  assert.equal(runHook("echo X= >> .env.example"), "allow");
  assert.equal(runHook("sed -i 's/a/b/' .env.example .env"), "ask");
  // an edit in one segment must not pair with a .env mention in a later one
  assert.equal(runHook("sed -i 's|a|b|' $S/dump.mjs && node --env-file=.env $S/dump.mjs"), "allow");
  assert.equal(runHook("sed -i 's/a/b/' x.txt; cat .env"), "allow");
  assert.equal(runHook("sed -i 's/a/b/' x.txt && echo y > .env"), "ask");
  // blocks still win over a pending .env ask
  assert.equal(runHook("echo SECRET=x > .env && sudo rm -rf /"), "block");
});

await test("e2e: a suppressed package ask does not suppress unrelated asks", () => {
  assert.equal(runHook("npx vue-tsc && git push --force-with-lease"), "ask");
  assert.equal(runHook("npm install eslint && git restore ."), "ask");
});

await test("e2e: chmod only prompts for risky modes", () => {
  assert.equal(runHook("chmod +x script.sh"), "allow");
  assert.equal(runHook("chmod 755 dir"), "allow");
  assert.equal(runHook("chmod 600 secret"), "allow");
  assert.equal(runHook("chmod 777 x"), "ask");
  assert.equal(runHook("chmod o+w x"), "ask");
  assert.equal(runHook("chmod -R 755 dir"), "ask");
  assert.equal(runHook("chmod u+s bin"), "ask");
  assert.equal(runHook("chmod 4755 bin"), "ask");
});

await test("e2e: blocks win over asks whatever the pattern order", () => {
  assert.equal(runHook("git restore . && rm -rf /home/lukas/notes"), "block");
  assert.equal(runHook("chmod 777 x && sudo rm -rf /"), "block");
});

await test("e2e: git stash drop is allowed", () => {
  assert.equal(runHook("git stash drop"), "allow");
  assert.equal(runHook("git stash drop stash@{1}"), "allow");
});

await test("e2e: git branch -D is allowed", () => {
  assert.equal(runHook("git branch -D feature/x"), "allow");
  assert.equal(runHook("git branch -vD feature/x"), "allow");
});
