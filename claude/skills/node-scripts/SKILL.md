---
name: node-scripts
description: Write or port standalone TypeScript scripts for Node.js. Use when writing a script or small CLI, or porting one from Deno or bash.
---

# Node scripts

Pick the setup by where the script lives and what it needs:

1. **Inside a project that already uses Node/vp**: follow the project's setup. Verify with its own check.
2. **Standalone, no npm packages**: a single `.ts` file, no config (below).
3. **Standalone that needs npm packages or several files**: a folder with the checked setup (below). Move a script from 2 to 3 when it first needs either.

## Rules Node imposes on every `.ts` file

Node 26 runs `.ts` by stripping types. It does not compile, so:

- Shebang `#!/usr/bin/env node`, then `chmod +x`. Keep the `.ts` extension.
- Only erasable syntax: no `enum`, `namespace`, or constructor parameter properties.
- `import type` for type-only imports.
- Relative imports carry the extension: `./lib/sh.ts`.
- Built-ins before packages: `fetch`, `node:child_process`, `util.parseArgs`, `util.styleText`, `fs.globSync`, `node:sqlite`, `node:test`, `Temporal`.
- Run commands with an argument list (`spawn`/`execFile`), never a shell string. `sh.ts` next to this skill has `run`, `text`, `exec`, `pipeTo` and `has`; copy it into the script folder (`lib/sh.ts`) or inline the part you need.
- `node` is the vp shim, so the Node version follows the `.node-version` of the directory the script runs from, which can be an older project. When a script needs a newer API (such as `Temporal`, Node 26), pin it in the shebang: `#!/usr/bin/env -S VP_NODE_VERSION=26 node`.

Single-file scripts have no type check. Verify by running them, so give each a cheap mode (`--help`, a dry run, or a read-only command).

## Checked setup

Three files in the folder root, plus `node_modules` in `.gitignore`:

`package.json`
```json
{
  "private": true,
  "type": "module",
  "scripts": { "check": "vp check" }
}
```
Then `vp add <runtime deps>` and `vp add -D @types/node@<node major> @tsconfig/node<node major> @tsconfig/node-ts`.

`tsconfig.json`
```json
{ "extends": ["@tsconfig/node26", "@tsconfig/node-ts"] }
```

`vite.config.ts` (without it `vp check` skips type checking)
```ts
export default {
  lint: { options: { typeAware: true, typeCheck: true } },
};
```

Add `lint.ignorePatterns` only for folders that are not Node code (for example a Deno subproject). `vp` honors `.gitignore`.

## Verify every change

After writing or editing any script in a checked setup, run `vp check` from the folder root and fix every error before reporting the work done. Use `vp check --fix` for formatting. Then run the script once.
