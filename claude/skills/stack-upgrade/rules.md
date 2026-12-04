# Rule catalog

One entry per rule: **check** (how to tell it's met), **apply** (deterministic
tool first, then agent work), **mode** (`auto`, `try`, `propose`; see
SKILL.md) and, where it matters, **applies when**.

No versions or values here. "As in the template" means: read the value from
the template clone (`$REF`), and the why from its `docs/decisions.md`.
`latest` means resolve it live (`vp view <pkg> version`, `vp toolchain`).

## Stage 2: runtime and package manager

**rt.node**: Node pinned to the template's LTS major, latest patch.

- check: `.node-version` exists, major equals `$REF/.node-version`.
- apply: write the version. Vite+ downloads it on the next `vp` command.
- mode: auto.

**rt.deploy-node**: every other place that names a Node version agrees.

- check: `rg -n "node[:@-]?[0-9]{2}|NODE_VERSION|node-version" --hidden -g '!node_modules' -g '!*.lock*'`
  over Dockerfiles, `nixpacks.toml`, CI configs, `engines`.
- apply: set them to the same major.
- mode: auto. applies when: such files exist.

**pm.pnpm**: pnpm, the template's major, in `packageManager`.

- check: `packageManager` in `package.json` starts with `pnpm@<major>`;
  `pnpm-lock.yaml` exists; no `package-lock.json`, `yarn.lock`, `bun.lock*`.
- apply: set the field to the latest pnpm of that major, delete foreign
  lockfiles, `vp install`.
- mode: auto when already pnpm; try when switching from another manager
  (resolution changes can surface hidden dependency bugs).

**pm.allow-builds**: every dependency build script is decided.

- check: `vp install` prints no warning or error about ignored or unreviewed
  build scripts.
- apply: list each package under `allowBuilds:` in `pnpm-workspace.yaml`,
  `false` unless the package doesn't work without its build (prebuilt
  binaries are preferred, see the template's db layer).
- mode: auto.

**pm.npmrc**: no leftover `.npmrc` settings the current pnpm no longer needs
or reads from there (`shamefully-hoist`, `node-linker`, script flags).

- apply: remove them, `vp install`, gate. Keep auth/registry lines.
- mode: try.

## Stage 3: Vite+

**vp.adopted**: the project runs on Vite+.

- check: `vite-plus` in devDependencies.
- apply: `vp migrate --no-interactive --no-agent --no-editor --no-hooks`
  (the agent tooling and hooks come from the template in stages 7–8). It
  replaces standalone vitest, prettier and friends where it can. Then port
  the rest by hand from the template.
- mode: try.

**vp.version**: Vite+ is the global CLI's version, and the catalog trio
agrees.

- check: catalog `vite-plus` equals `vp --version`; the `vite` alias
  points at the `@voidzero-dev/vite-plus-core` version and `vitest` at the
  exact version that `vp toolchain` reports for it.
- apply: `vp migrate --no-interactive --no-agent --no-editor --no-hooks`,
  which bumps `vite-plus` and the `vite` alias. Then set `vitest` from
  `vp toolchain`. Keep the config or import changes migrate makes.
- mode: auto.

**vp.workspace**: `pnpm-workspace.yaml` holds only what the template's has:
catalog, the overrides that apply it, `allowBuilds`, peer rules.

- check: compare keys with `$REF/pnpm-workspace.yaml`. Every extra
  workaround carries an `ISSUE` / `DELETE WHEN` comment.
- apply: remove workarounds whose condition is met (read the condition's
  release notes first); add a comment pair to the ones that stay.
- mode: try.

**vp.config**: `vite.config.ts` exports `defineConfig` from `vite-plus` with
`staged`, `fmt` and `lint` blocks shaped like the template's.

- apply: port block by block from `$REF/vite.config.ts`. Keep project rules
  that are stricter.
- mode: try. A new lint category that floods errors becomes a proposal with
  the error count.

**vp.scripts**: plain `package.json` scripts, no `run.tasks`; script names
and the full-gate script as in the template.

- check: `rg -n "run:\s*\{|tasks:" vite.config.ts`; compare `scripts`.
- apply: move `run.tasks` chains into scripts; rename to the template's names
  and update every caller (hooks, CI, docs, `CLAUDE.md`).
- mode: try.

**vp.legacy-tools**: nothing Vite+ replaces is still installed (prettier,
husky, lint-staged, standalone oxlint, `vitest.config.*` duplicating the test
block, `simple-git-hooks`).

- check: `package.json`, config files, `.husky/`.
- apply: remove, move their config into `vite.config.ts`, `vp install`.
- mode: auto when Vite+ already covers the setting; try otherwise.

## Stage 4: Nuxt

**nx.version**: Nuxt group on the latest minor of the current major.

- check: `vp outdated nuxt` and the `@nuxt/*`, `vue`, `vue-router` rows.
- apply: `vpx nuxt upgrade --dedupe`, then bump the rest of the group
  (`@nuxt/*` modules, `vue`, `vue-router`, `nitropack` if declared) in the
  same commit.
- mode: auto.

**nx.major**: on the latest Nuxt major.

- check: `vp view nuxt version` vs. declared major.
- apply: the official upgrade guide and the codemod it names, then repair.
  Its own commit series.
- mode: try for 3→4 on a project that already has the 4-style layout or a
  small codebase; propose otherwise.

## Stage 5: other dependencies

**dep.in-range**: no outdated patch or minor in direct dependencies.

- apply: see SKILL.md stage 5. Name packages explicitly; never a bare
  `update --latest`.
- mode: auto.

**dep.majors**: majors whose breaking changes provably don't touch the
code go with the batch; majors that need code changes go one per commit.

- mode: try. A major that needs a migration across many files: propose.

**dep.types**: TypeScript on the template's major (the template's **Revisit
when** list says when to move).

- mode: auto.

## Stage 6: Nuxt config and conventions

**nx.layout**: Nuxt 4 directory layout (`app/`, `server/`, `shared/` at the
root).

- apply: the Nuxt 4 codemod or `git mv`, then fix aliases.
- mode: propose (touches every file path).

**nx.tsconfig**: root `tsconfig.json` is the project-references shape from
the template; no `server/tsconfig.json`.

- apply: copy `$REF/tsconfig.json`, delete `server/tsconfig.json`,
  `vpx nuxt prepare`, typecheck.
- mode: auto.

**nx.compat**: `future.compatibilityVersion` and a `compatibilityDate` as in
the template.

- apply: set them, gate, read the behaviour changes the compat version lists
  and search the code for each.
- mode: try.

**nx.flags**: the template's `experimental` flags.

- apply: one flag at a time, gate after each. `staticRoutes`: first
  `rg "addRoute\("`; any hit means move those routes to the `pages:extend`
  hook or skip the flag.
- mode: try.

**nx.nitro-target**: Nitro esbuild target as in the template.

- mode: auto.

**nx.postinstall**: `postinstall: nuxt prepare`.

- mode: auto.

**nx.health**: `server/api/health` route.

- mode: auto. applies when: the app has a server (not `ssr: false` static
  only).

**nx.env**: `.env.example` lists every env var the app reads, each mapped
through `runtimeConfig` and the `NUXT_` prefix.

- check: `rg -n "process\.env\.|import\.meta\.env\." app server shared layers`
  outside config files; compare with `.env.example`.
- apply: move direct reads into `runtimeConfig`, list them in
  `.env.example`.
- mode: try.

**nx.runtime-schema**: runtime config validated with zod at server start, as
in the template's db layer.

- mode: propose. applies when: the app reads secrets or URLs from env.

**nx.explicit-imports**: own code imported explicitly
(`imports: { scan: false }`, `components: { dirs: [] }`).

- apply: flip the config, run `vp run typecheck`, add an import for each
  error. Typecheck lists every spot, so this is mechanical but wide.
- mode: propose (touches most files). State the file count in the proposal.

**nx.server-imports**: server code imports from `nuxt/server`, not `h3`.

- mode: auto. applies when: the compat version from nx.compat is active.

**lib.vueuse**: `@vueuse/core` instead of the `@vueuse/nuxt` module.

- apply: remove the module, add imports (typecheck lists them).
- mode: try. applies when: VueUse is used.

**lib.ts-reset**: `@total-typescript/ts-reset` and `reset.d.ts` as in the
template.

- mode: try (it can surface real type errors; fix them, they're bugs).

**lib.icons**: icons from a local `@iconify-json/*` collection, no network.

- mode: auto. applies when: `@nuxt/icon` or `@nuxt/ui` is used.

**lib.zod**: zod on the template's major.

- mode: try within a major; propose a major migration with the file count.
  applies when: zod is used.

**lib.nuxt-ui**: Nuxt UI on the template's major.

- mode: propose for a major. applies when: Nuxt UI is used. Never introduce
  Nuxt UI, a db layer or other template add-ons into a project without them.

## Stage 7: lint, types, tests, gates

**lt.eslint-vue-only**: ESLint only for Vue `<template>` rules, with
`eslint-plugin-oxlint` turning off what oxlint covers; config as in
`$REF/eslint.config.mjs`.

- mode: try. Rules the project had in ESLint that oxlint lacks: keep them
  in the ESLint config and say so in the report.

**lt.severities**: lint rules are `error` or `off`, never `warn`.

- mode: auto (a `warn` rule with hits becomes `error` plus fixes, or `off`
  if the hits are noise; say which).

**ts.layout**: test projects `unit`, `nuxt`, `e2e` as in the template's
`test` block and `test/` folders.

- mode: try when tests exist (move and configure); propose when the project
  has none (one example per kind, copied and adapted from the template).

**ts.imports**: tests import from `vitest` (see the template's decisions for
why, and its **Revisit when** for when this flips).

- mode: auto.

**ts.browser**: e2e browser tests use the installed Chrome, no browser
download.

- mode: auto. applies when: browser e2e tests exist.

**gate.hooks**: `.vite-hooks/pre-commit` and `pre-push` as in the template,
installed by the `prepare` script.

- check: files equal the template's; `prepare` script present.
- apply: copy, `vp config`.
- mode: auto.

## Stage 8: AI tooling

**ai.claude-md**: a short `CLAUDE.md` whose commands exist and match the
scripts, plus the template's sections that apply (imports rule if
nx.explicit-imports is on, where things go, env vars, commit style).

- apply: merge, don't overwrite. Keep project-specific content; remove
  commands that no longer exist; follow the template's "context stays short"
  principle.
- mode: try.

**ai.hooks**: `.claude/settings.json` has the template's post-edit and
session-start hooks; the hook scripts are copied and executable.

- apply: merge into existing settings, never drop the project's own keys.
- mode: auto.

**ai.plugins**: `extraKnownMarketplaces` and `enabledPlugins` as in the
template.

- mode: auto.

**ai.skills**: `.claude/skills/run-app` and `verify`, adapted to this
project (port, health route, how to start it, services it needs).

- mode: try.

**ai.rules**: path-scoped `.claude/rules/` from the template whose subject
the project has (`vue.md`; `db.md` only with a db).

- mode: auto.

**ai.worktree**: `.worktreeinclude` and the `.gitignore` entries for
personal Claude Code overrides and worktrees, as in the template.

- mode: auto.

**ai.decisions**: `docs/decisions.md` exists, at least with the
**Deviations from the template** section, and the project's real choices.

- apply: create it from what this run learned. Short.
- mode: try.

**ai.upkeep-routine**: a scheduled upkeep routine like the template's
`.claude/routines/`.

- mode: propose.
