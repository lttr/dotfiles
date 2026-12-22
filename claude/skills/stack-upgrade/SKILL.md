---
name: stack-upgrade
description: Upgrade a Nuxt project and bring it to the current best practices, in stages - runtime and pnpm, Vite+, Nuxt, other dependencies, config and conventions, lint and tests, CI/CD (including Nixpacks to Railpack), AI tooling, then new possibilities from the release notes. Uses deterministic tools first (vp migrate, nuxt upgrade, codemods), agent repairs second. Idempotent - a re-run only acts on what is still off. Use when the user says "stack upgrade", "nuxt upgrade", "upgrade this project", "bring it to the template", "modernize this Nuxt app", or "assess the project".
argument-hint: "[assess] [--template <path-or-github-url>]"
disable-model-invocation: true
allowed-tools: Bash, Read, Write, Edit, Glob, Grep, WebFetch, WebSearch
---

# Stack upgrade

Brings one Nuxt project to the **desired state**: latest stable versions, plus
the setup and conventions the **reference template** records. Works in
stages, cheapest and most foundational first. Every stage tries a
deterministic tool before agent work, verifies, and commits on its own.

The run converges. Run it again on the same project and it does only what is
still off: rules already met are skipped, and rules the project deviates from
on purpose are not proposed again.

**Assess mode** (`/stack-upgrade assess`): run §0 and §1, print the rule table
and the stage plan, stop. Nothing is changed: no branch, no install, no edit.

## The reference template

The rulebook is not in this skill. It is the template repo, by default
`https://github.com/lttr/nuxt-template` (override with `--template`):

- `docs/decisions.md` says **what** to have and **why**.
- The template's files (`vite.config.ts`, `nuxt.config.ts`,
  `pnpm-workspace.yaml`, `eslint.config.mjs`, `.claude/`, `.vite-hooks/`, …)
  show **how**. Port from them; never write those files from memory.
- Its pinned versions are a **known-good floor**, not the target. Targets
  are the latest stable releases resolved live. When latest breaks and the
  repair loop runs out, fall back to the template's versions.

`${CLAUDE_SKILL_DIR}/rules.md` is the catalog: one entry per rule with how to
check it, how to apply it, its mode and its known hazards. It names no
versions or values. Those come from the template.

Get a fresh copy once per run:

```bash
REF=$(mktemp -d)/template
git clone --depth 1 <template-url> "$REF"     # or use the local path as is
```

**The template is a source of settings, not of text or style.** What gets
ported is adapted to the project:

- Keep the project's formatting, script names, folder layout and commit
  style. Hooks and docs call the project's own gate script, whatever it is
  named.
- Don't copy the template's comments. A comment that explains what a
  framework option does repeats the documentation. Write a comment only for
  a reason specific to this project (why a rule is off, why a workaround
  stays).
- Don't carry settings that equal the default, from the template or in the
  project. The template's first principle is defaults first.
- Never introduce an add-on the project doesn't have (Nuxt UI, a db layer,
  zod, a `docs/` folder).

## Single package or workspace

The template is a single package. The project may be a pnpm workspace with
the Nuxt app in a subfolder; both shapes are fine and the run never proposes
changing one into the other. In §0 find the two places:

- **`$ROOT`**: the repo root. Workspace-level things live here: Node and
  pnpm pins, `pnpm-workspace.yaml`, the lockfile, `vite.config.ts` with
  `fmt`, `lint` and `staged`, git hooks, `CLAUDE.md`, `.claude/`.
- **`$APP`**: the folder with `nuxt.config.*`. App-level things live here:
  Nuxt and its dependencies, `nuxt.config.ts`, `tsconfig.json`, the ESLint
  config, tests, `.env.example`, the `postinstall` script.

In a single package both are the same folder. In a workspace, a template
file maps to whichever of the two the project already uses for it, paths in
a rule's check are relative to `$APP` for app-level rules, Nuxt commands
run in `$APP`, and dependency commands name the package
(`vp update --filter <pkg> --latest <dep> …`). With several Nuxt apps, ask
which one; one app per run.

Decisions in the template that describe **its own shape** are not rules and
not rule candidates: single package, the example feature, which add-ons it
ships as layers.

## Prerequisites

- `vp` (Vite+) on PATH, `git`, Node. `gh` for release notes; without it, read
  them with WebFetch.
- The project must be Nuxt 3 or newer. Nuxt 2 is a rewrite, not an upgrade:
  stop and say so.
- Not started by this skill: databases, external services, logins. A project
  that needs them for its gate or to run must document how. What can't run
  goes under **Not verified** in the report.

## Modes of a rule

Each rule in `rules.md` has a mode. It decides what the run does with a gap:

- **auto**: mechanical and low risk. Apply, verify, commit.
- **try**: apply, run the gate. Keep it if the gate is green and the diff is
  small and obviously right. Otherwise revert and turn it into a proposal.
- **propose**: a refactor or a decision that changes the project's character.
  Never applied without the user's go.

A rule also has an **applies-when** condition. A rule that doesn't apply is
`n/a`, not a gap.

## Deviations: what makes re-runs idempotent

A project that differs from the template on purpose says so **in its code, at
the place the difference lives**. No separate decisions file is created.

- A lint exception, a flag that is not set, a workaround that stays: a
  comment next to it with the reason.
- Only when there is no such place (a declined refactor, a layout the project
  keeps): one line in the project's `CLAUDE.md`, in the section it belongs
  to, stating the project's convention as a fact ("Tests live next to the
  code they test"). Not a table, not a history.

In §1 a gap with such a comment or line is a **deviation** and counts as met.
When the user declines a proposal, record it this way in the same run.

## 0. Preflight

1. `git status --short` must be empty. If not, stop and ask the user to
   commit or stash.
2. Read the repo root, `git log --oneline -15`, the project's `CLAUDE.md`.
   Set `$ROOT` and `$APP`.
   **Commit style:** match the repo's. Only when it has no recognizable
   style, use Conventional Commits (`build:` runtime and toolchain, `deps:`
   versions, `refactor:` code moves, `chore:` config, `docs:` docs).
3. Fetch the template (above).
4. Not in assess mode: `git switch -c upgrade/<YYYY-MM-DD>`. Always a
   branch; never push it and never commit to the default branch, which may
   deploy.
5. **Baseline gate.** Find the project's full gate: the one `CLAUDE.md`
   names, else a `check:all`, `check` or `verify` script, else assemble one
   from `package.json` scripts (format/lint, typecheck, test). Run it, and
   run the build too if the gate has none. Record what is already red.
   Pre-existing failures are not this run's fault, but a stage must not add
   new ones. If install itself fails, note it and let stage 2 repair install
   first.

## 1. Assess

Walk every rule in `rules.md` and mark it **ok**, **gap**, **n/a** or
**deviation**. Then read the template's `docs/decisions.md` against the
catalog: a decision there that no rule covers, and that is not about the
template's own shape, is a **new rule candidate**.
Treat it as `propose`, and in the final report suggest adding it to
`rules.md`.

Print a table grouped by stage: rule, status, mode, one-line evidence. In
assess mode, stop here.

## 2–9. Stages

The stages are the sections of `rules.md`, in this order. Each one runs the
things later stages run under.

| Stage | Covers                         | Deterministic tools                              |
| ----- | ------------------------------ | ------------------------------------------------ |
| 2     | Runtime and package manager    | `vp install`                                     |
| 3     | Vite+                          | `vp upgrade`, `vp migrate`                       |
| 4     | Nuxt and its group             | `vpx nuxt upgrade --dedupe`, official codemods   |
| 5     | Other dependencies             | `vp outdated`, `vp update --latest <pkg> …`      |
| 6     | Nuxt config and conventions    | `vpx nuxt prepare`, typecheck as the to-do list  |
| 7     | Lint, tests, gates             | `vp check --fix`, `vp config`                    |
| 8     | CI/CD                          | `railpack plan`, `railpack build`                |
| 9     | AI tooling                     | copy from the template, then adapt               |

Per stage, loop:

1. Take the stage's gaps in `auto` and `try` mode.
2. **Deterministic first.** Run the tool the rule names. Read what it
   changed, in the diff and the lockfile, not in the tool's closing message.
   Keep what it did, unless it contradicts a template decision or a
   deviation.
3. **Agent second.** Close what the tool left: fix type errors, adapt code to
   new APIs, port config from the template's file.
4. Run the gate. In stages 4–6 also run the build, and when the project
   documents how to run without external services, start the built server
   and request one page and one API route. Stop what you started.
5. Repair. At most **3 verify cycles per stage**. On the third red, revert
   the stage's `try` rules (they become proposals), keep the `auto` ones if
   green without them, else stop the run and report. Don't pile further
   stages on a red one.
6. Commit: one commit per stage, or per rule when a rule's diff stands alone
   (a codemod, a big rename, the lint adoption). After a commit, re-read
   files the pre-commit hook may have rewritten.
7. If the project's `CLAUDE.md` names a version, command or convention this
   stage changed, update it in the same commit. Keep it short.

**Never, in any stage:** edit, skip or weaken a test to make the gate pass
(adapting a test's mocks to an API that moved is a repair, changing what it
asserts is not); widen a version range to dodge a peer conflict; touch files
unrelated to the upgrade; push.

### Stage 4: Nuxt majors

A new Nuxt **major** is its own commit series. Read the official upgrade
guide, run the codemod it names, then repair. If the project is on Nuxt 3
and old (no `app/` dir, Options API everywhere, Nuxt 2-era modules), stop
after the codemod and report what is left rather than hand-rewriting the
app.

### Stage 5: other dependencies

1. `vp outdated`. Patch and minor bumps go in one batch. Always name the
   packages: `vp update --latest <pkg> <pkg>`, never a bare `--latest`.
   Leave exact pins, `catalog:` entries and overridden packages alone; list
   them in the report.
2. For **every major**, read the release notes first:

   ```bash
   gh api repos/<owner>/<repo>/releases/tags/<tag> --jq .body
   ```

   Monorepos tag per package; match the tag to _this_ package. When the
   notes are thin for a big jump, read the changelog or migration guide.
3. A major goes into the batch only when its breaking changes **provably**
   don't touch the code: for each item you searched the source and found
   nothing. Auto-imported symbols have no import line, so search by name
   (`rg '\bsymbol\b'`). Put the evidence in the commit body.
4. A major that needs code changes gets its own commit. A major whose effect
   the gate can't see (service workers, an SDK talking to a live API, auth)
   is a proposal, with the release-note link.
5. Groups move together or not at all: a framework and its first-party
   packages, a linter and its plugins, a test runner and its adapters.
6. A package with a codemod or migration CLI: run it, don't re-derive it.
7. On a red gate, drop the offending bump and re-verify; a dropped package
   goes in the report.

Keep every release note you read in stages 3–5: §10 reads them again.

### Stage 7: adopting the lint rules

A project without the template's lint setup can have dozens of findings on
day one. Don't propose the whole thing and don't disable rules to get
through. The run ends with the full rule set on and green:

1. Port the template's `lint` and `staged` blocks. Run `vp check --fix`.
2. List what is left **by rule and by file**. Take the rules smallest first
   and sort each one's hits:
   - **Config problem** (a file no tsconfig covers, generated files): fix
     the config (a tsconfig, `ignorePatterns`), not the code.
   - **Finding**: fix the code. This is the default and most hits are this,
     however many there are: a type guard instead of a cast, `toSorted`
     instead of `sort`, an import that was missing.
   - **Intended at this spot** (a retry loop awaits in sequence, a cast
     right after a validation): a local exception with the reason after
     `--`. `oxlint-disable-next-line` for one line, a
     `disable` / `enable` pair around one loop or block.
   - **Idiom of one area** (tests cast fixtures and build invalid input):
     an `overrides` entry for that path, with a comment saying why.
3. Gate green, commit: the rule set and its fixes together, or one commit
   per rule when the fixes are large.
4. Only now the dependent rules apply: ESLint reduced to what oxlint can't
   read, the git hooks, the post-edit hook.

Never turn a rule or a category off for the whole project, never use a
file-level disable, never use `warn`. The one exception: when fixing a rule
needs an architecture change (a validation layer the project doesn't have),
stop on that rule, leave its hits as local exceptions if there are few, and
otherwise ask the user before turning it off. Unvalidated boundaries the
exceptions mark go in the report as a proposal.

### Stage 8: CI/CD

Upgrade what builds and ships the project, keep the platform and the shape
of the pipeline. The gate doesn't cover this, so what you couldn't build
locally goes under **Not verified**. Edit the repo only: a setting to switch
on the hosting platform is a **manual step** in the report.

## 10. New possibilities

Read the release notes from stages 3–5 again, with one question: **what does
the new version let this project do better?** Look for:

- a workaround, override or setting that a new default now makes
  unnecessary (deleting config is the best kind of change),
- a deprecation the project still uses,
- a new API or pattern that replaces code the project has.

Check only what the project actually uses. Every find is `propose`, with the
source link and the files it would touch.

## 11. Report and the user's decision

Print:

1. **Applied**: commit list, one line each.
2. **Gate**: before vs. after, including failures that were already red.
3. **Proposals**: numbered. Each with the rule or find, what it changes,
   rough size (files, risk), why it's worth it, source.
4. **Not possible**: what failed and why, what a human would have to do.
5. **New rule candidates** for `rules.md`.
6. **Not verified**: what the gate can't see (runtime behaviour against live
   services, visuals, deploy).
7. **Manual steps**: settings to change outside the repo, and when.

Then ask which proposals to do, as `**?**` questions. For each answer:

- **yes**: apply it as a `try` rule with the same loop and its own commit.
- **no**: record the deviation (see Deviations) and commit it.
- **later**: do nothing; it comes up again next run.

Finish by naming the branch. It is not pushed; delivery is the user's call.
