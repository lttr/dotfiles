# Rule catalog

One entry per rule: **check** (how to tell it's met), **apply** (deterministic
tool first, then agent work), **mode** (`auto`, `try`, `propose`; see
SKILL.md), **applies when**, and **hazards** found in earlier runs.

No versions or values here. "As in the template" means: read the value from
the template clone (`$REF`), and the why from its `docs/decisions.md`. Port
the setting, not the template's comments or formatting. `latest` means
resolve it live (`vp view <pkg> version`).

Stages 2, 3, 8 and 9 and the hooks are workspace-level (`$ROOT`); stages 4–6,
ESLint and tests are app-level (`$APP`). See SKILL.md.

Rules in a table are simple: the check is "the project has it as in the
template", the apply is "port it".

## Stage 2: runtime and package manager

**rt.node**: Node on the template's major, everywhere a version is named.

- check: `.node-version` exists and its major equals `$REF/.node-version`;
  `rg -n "node[:@-]?[0-9]{2}|NODE_VERSION|node-version" --hidden -g '!node_modules' -g '!*.lock*'`
  over Dockerfiles, `nixpacks.toml`, `railpack.json`, CI configs and `engines` agrees.
- apply: set the major. Keep the project's precision: a bare major stays a
  bare major, an exact version gets the latest patch.
- mode: auto.

**pm.pnpm**: pnpm on the template's major, in `packageManager`.

- check: the field starts with `pnpm@<major>`; `pnpm-lock.yaml` exists; no
  `package-lock.json`, `yarn.lock`, `bun.lock*`. The minor is not checked.
- apply: set the field to the latest pnpm of that major, delete foreign
  lockfiles, `vp install`.
- mode: auto when already pnpm; try when switching from another manager.

**pm.allow-builds**: every dependency build script is decided.

- check: `vp install` prints no warning about ignored or unreviewed build
  scripts.
- apply: list each package under `allowBuilds:` in `pnpm-workspace.yaml`,
  `false` unless the package doesn't work without its build.
- mode: auto.

**pm.leftovers**: no settings the current pnpm no longer needs: `.npmrc`
lines (`shamefully-hoist`, `node-linker`, script flags) and
`pnpm-workspace.yaml` entries that name versions no longer installed
(`minimumReleaseAgeExclude`, stale overrides).

- apply: remove, `vp install`, gate. Keep auth and registry lines. A
  workaround with an `ISSUE` / `DELETE WHEN` comment is removed only when its
  condition is met; one without a comment that still does something gets
  the comment pair.
- mode: try.

## Stage 3: Vite+

`vp upgrade` first (updates the global CLI; `vp migrate` then moves the
project to that version).

**vp.adopted**: the project runs on Vite+ at the global CLI's version.

- check: `vite-plus` in devDependencies; its installed version equals
  `vp --version`; the `vite` catalog alias points at the
  `@voidzero-dev/vite-plus-core` version `vp toolchain` shows.
- apply: `vp migrate --no-interactive --no-agent --no-editor --no-hooks`
  (hooks and agent tooling come from the template in stages 7 and 9). It bumps
  `vite-plus` and the `vite` alias and replaces standalone vitest, prettier
  and friends where it can. Keep the config and import changes it makes.
- mode: auto when Vite+ is already there; try when adopting it.

**vp.vitest-pin**: `vitest` is a direct dependency pinned in the catalog to
the exact version `vp toolchain` reports.

- mode: auto. applies when: the project uses `@nuxt/test-utils`. Without it,
  don't declare `vitest` at all.

**vp.legacy-tools**: nothing Vite+ replaces is still installed (prettier,
husky, lint-staged, `simple-git-hooks`, standalone oxlint, a
`vitest.config.*` duplicating the test block).

- apply: remove, move their config into `vite.config.ts`, `vp install`.
- mode: auto when Vite+ already covers the setting; try otherwise.

**cfg.editorconfig**: no `.editorconfig`.

- apply: delete it. First run `vp fmt --check`; after deleting, run it
  again. If files would now change, the formatter was reading a value from
  it: put that value into the `fmt` block instead.
- mode: auto.

**vp.fmt**: `vite.config.ts` exports `defineConfig` from `vite-plus` with a
`fmt` block.

- apply: add the block with the project's existing style (quotes, commas).
  The template's style is not ported over a project that has one.
- mode: auto.

## Stage 4: Nuxt

**nx.version**: Nuxt group on the latest minor of the current major.

- check: `vp outdated`, the `nuxt`, `@nuxt/*`, `vue`, `vue-router` rows.
- apply: `vpx nuxt upgrade --dedupe`, then
  `vp update --latest <the rest of the group>` in the same commit.
- hazard: `nuxt upgrade` can print "already using the latest version" with
  the old number after installing the new one. Trust `package.json` and the
  lockfile.
- mode: auto.

**nx.major**: on the latest Nuxt major.

- check: `vp view nuxt version` vs. declared major.
- apply: the official upgrade guide and the codemod it names, then repair.
- mode: try for a project that already has the new major's layout or a
  small codebase; propose otherwise.

## Stage 5: other dependencies

Procedure in SKILL.md.

**dep.in-range**: no outdated patch or minor in direct dependencies. mode:
auto.

**dep.majors**: no outdated major. mode: try when the breaking changes
provably don't touch the code or the fix is small; propose when the gate
can't see the effect or the migration is wide.

**dep.typescript**: TypeScript on the template's major, not `latest` (the
template's **Revisit when** list says when to move). mode: auto.

## Stage 6: Nuxt config and conventions

| Rule             | What                                                                       | Mode | Applies when                 |
| ---------------- | -------------------------------------------------------------------------- | ---- | ---------------------------- |
| nx.tsconfig      | Root `tsconfig.json` is the project-references shape; no `server/tsconfig.json`. | auto |                              |
| nx.nitro-target  | Nitro esbuild target.                                                      | auto |                              |
| nx.postinstall   | `postinstall: nuxt prepare`.                                               | auto |                              |
| nx.health        | `server/api/health` route.                                                 | auto | the app has a server         |
| lib.icons        | Icons from a local `@iconify-json/*` collection.                           | auto | `@nuxt/icon` or Nuxt UI used |
| lib.ts-reset     | `@total-typescript/ts-reset` and `reset.d.ts`. Errors it surfaces are bugs; fix them. | try  |                    |
| lib.zod          | zod on the template's major. A major migration: propose, with file count.  | try  | zod is used                  |
| lib.nuxt-ui      | Nuxt UI on the template's major.                                           | propose | Nuxt UI is used           |

**nx.layout**: Nuxt 4 directory layout (`app/`, `server/`, `shared/`).

- apply: the Nuxt 4 codemod or `git mv`, then fix aliases.
- mode: propose (touches every file path).

**nx.compat**: `future.compatibilityVersion` and `compatibilityDate` as in
the template, and server code that imports explicitly.

- apply: set both, `vpx nuxt prepare`, typecheck. The compat version flips
  defaults; read which in the Nuxt docs for that version and search the code
  for each. The one that always needs edits: Nitro auto-imports are off
  (`experimental.nitroAutoImports` defaults to `false`), so every server
  file imports its helpers from `nuxt/server` and the project's own server
  utils by path. Typecheck lists every spot.
- hazards:
  - A helper `nuxt/server` doesn't export (cache helpers such as
    `defineCachedFunction` while Nuxt ships Nitro 2) comes from
    `nitropack/runtime`. Check the export before writing the import.
  - A module that imports from Nitro's `#imports` breaks the build with
    "is not exported by virtual:#imports". Then set
    `experimental.nitroAutoImports: true` with an `ISSUE` / `DELETE WHEN`
    comment, keep the project's own utils out with a `nitro.imports`
    filter, and keep the explicit imports.
  - Relative imports in `nuxt.config.ts` need the file extension.
  - Tests that stubbed auto-imported globals (`vi.stubGlobal`) now mock the
    module the code imports from.
- mode: try. One commit: config and imports belong together.

**nx.flags**: the template's `experimental` flags.

- apply: one flag at a time, gate after each. `staticRoutes`: first
  `rg "addRoute\("`; any hit means move those routes to the `pages:extend`
  hook or skip the flag.
- mode: try.

**cfg.defaults**: no option in `nuxt.config.ts`, `vite.config.ts` or the
ESLint config that only restates the default, and no comment that only
restates the docs.

- check: for each option the template doesn't set, look up its default.
- apply: remove it, regenerate (`vpx nuxt prepare`), and compare the
  effective config before and after (`.nuxt/` output,
  `vpx eslint --print-config <file>`). Keep it when anything differs.
- mode: try.

**nx.env**: `.env.example` lists every env var the app reads, each mapped
through `runtimeConfig` and the `NUXT_` prefix.

- check: `rg -n "process\.env\.|import\.meta\.env\." app server shared layers`.
  Reads in config files are fine.
- apply: move direct reads into `runtimeConfig`, list them in
  `.env.example`.
- mode: try.

**nx.runtime-schema**: runtime config validated at server start, as in the
template's db layer.

- mode: propose. applies when: the app reads secrets or URLs from env and
  already uses zod.

**nx.explicit-imports**: own app code imported explicitly
(`imports: { scan: false }`, `components: { dirs: [] }`).

- apply: flip the config, run typecheck, add an import for each error.
  `vue` and `vue-router` become direct dependencies (code imports them).
- hazard: vue-tsc reports a composable without an import but **not a
  component**. Find those by tag: list the files under `components/`,
  `rg` each name in templates, add the imports, then build and check that
  a rendered page contains no unresolved custom tags.
- hazard: `scan: false` also drops composables a module registers with
  `addImportsDir` (NuxtHub's `useUpload`). A missing name the project
  doesn't define comes from a module; import it from the module's path.
- mode: try. Auto-importing own code is no longer the practice; propose
  only when the count runs into hundreds of files, and state it.

**lib.vueuse**: `@vueuse/core` instead of the `@vueuse/nuxt` module.

- apply: remove the module, add imports (typecheck lists them).
- mode: try. applies when: VueUse is used.

## Stage 7: lint, tests, gates

**lt.oxlint**: the template's `lint` block in `vite.config.ts`, and the gate
script runs `vp check`.

- apply: the adoption procedure in SKILL.md (port, autofix, sort hits by
  rule, fix or add a local exception, green). Keep project rules that are
  stricter.
- hazard: a script outside every tsconfig gets `TS2591` from type-aware
  lint; give its folder a tsconfig or ignore it.
- mode: try. It ends green with every rule on; it is reverted only when
  the tool itself fails.

**lt.eslint-vue-only**: ESLint only for what oxlint can't read (Vue
`<template>` rules), with `eslint-plugin-oxlint` appended last; shape as in
`$REF/eslint.config.mjs`.

- apply: ignore script files, append the oxlint config. Keep the project's
  own template-level plugins and rules.
- mode: try. applies when: lt.oxlint is green.

**lt.nuxt-ui-classes**: `ui.eslint` in `nuxt.config.ts` as in the template
(needs `eslint-plugin-better-tailwindcss`).

- apply: port, fix the hits. Touched components go under **Not verified**.
- mode: try. applies when: Nuxt UI is used and lt.eslint-vue-only is green.

**lt.severities**: lint rules are `error` or `off`, never `warn`.

- mode: auto (a `warn` rule with hits becomes `error` plus fixes, or `off`
  with a reason; say which).

**gate.hooks**: `.vite-hooks/pre-commit` runs `vp staged` (with a `staged`
block in `vite.config.ts`); `pre-push` runs only what pre-commit doesn't
(typecheck, ESLint for Vue, tests), never the same checks again;
`prepare: vp config` installs them.

- apply: port, with the project's own script names in `pre-push`;
  `vp config`.
- mode: auto. applies when: lt.oxlint is green.

**ts.imports**: tests import from `vitest`.

- mode: auto. applies when: the project uses `@nuxt/test-utils` (the
  template's decisions say why). Without it, `vite-plus/test` is right.

**ts.layout**: test projects `unit`, `nuxt`, `e2e` as in the template's
`test` block.

- mode: propose. A project with tests next to its code keeps them there
  unless the user wants the move; a project with no tests gets one example
  per kind proposed.

**ts.browser**: e2e browser tests use the installed Chrome.

- mode: auto. applies when: browser e2e tests exist.

**vp.scripts**: plain `package.json` scripts, no `run.tasks`.

- mode: propose. Script names stay the project's. applies when: single
  package. A workspace keeps its tasks (they cache across packages).

## Stage 8: CI/CD

**ci.upgrade**: CI actions, images and tools on their latest stable major,
and the pipeline calls commands that still exist after stages 2–7.

- hazard: images that hold data (databases) are propose only.
- mode: try. applies when: the repo has CI or deploy config.

**ci.railpack**: Railpack instead of Nixpacks.

- check: no `nixpacks` in the repo (config, `NIXPACKS_*`, `railway.json`,
  docs). It can also be only a platform setting; ask when the deploy target
  suggests it.
- apply: read the current docs (`https://railpack.com/config/file`,
  `https://railpack.com/languages/node`). Delete `nixpacks.toml` and start
  with no config; add `railpack.json` only for what detection gets wrong.
- verify: `railpack plan .`, then `railpack build .` and request a page.
- manual step: switch the build pack and rename `NIXPACKS_*` variables on
  the platform, together with the merge.
- mode: try.

**ci.image-boots**: the production image builds, applies its migrations and
starts.

- check: build the image, run it with its own start command, request a page.
- hazard: `nuxt db migrate` can crash only in the image, until `buildDir` is
  pinned.
- mode: auto. applies when: the project deploys as an image.

## Stage 9: AI tooling

| Rule          | What                                                                                   | Mode |
| ------------- | -------------------------------------------------------------------------------------- | ---- |
| ai.plugins    | `extraKnownMarketplaces` and `enabledPlugins` in `.claude/settings.json`.               | auto |
| ai.worktree   | `.worktreeinclude` (only the entries the project has) and the `.gitignore` lines for personal Claude Code overrides and worktrees. | auto |
| ai.rules      | Path-scoped `.claude/rules/` whose subject the project has, adapted to its commands.    | auto |
| ai.upkeep     | A scheduled upkeep routine like the template's `.claude/routines/`.                     | propose |

**ai.hooks**: `.claude/settings.json` has the session-start hook, and the
post-edit hook once lt.oxlint is green; scripts copied and executable.

- apply: merge into existing settings, never drop the project's own keys.
- mode: auto.

**ai.claude-md**: a short `CLAUDE.md` whose commands exist and match the
scripts, and that states the conventions this run introduced (imports, the
gate, hooks).

- apply: edit in place. Keep project-specific content; remove commands that
  no longer exist; state conventions as facts, without history or reasons
  the code already carries.
- mode: try.

**ai.skills**: `.claude/skills/run-app` and `verify`, adapted to this
project (port, health route, how to start it, services it needs).

- mode: try. A project skill that already covers it stays.
