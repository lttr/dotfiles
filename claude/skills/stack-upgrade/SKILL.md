---
name: stack-upgrade
description: Upgrade a Nuxt project and bring it to the current best practices, in stages - runtime and pnpm, Vite+, Nuxt, other dependencies, config and conventions, lint and tests, AI tooling, then new possibilities from the release notes. Uses deterministic tools first (vp migrate, nuxt upgrade, codemods), agent repairs second. Idempotent - a re-run only acts on what is still off. Use when the user says "stack upgrade", "nuxt upgrade", "upgrade this project", "bring it to the template", "modernize this Nuxt app", or "assess the project".
argument-hint: "[assess] [--template <path-or-github-url>]"
disable-model-invocation: true
allowed-tools: Bash, Read, Write, Edit, Glob, Grep, WebFetch, WebSearch, Skill
---

# Stack upgrade

Brings one Nuxt project to the **desired state**: latest stable versions, plus
the setup and conventions the **reference template** records. Works in
stages, cheapest and most foundational first. Every stage tries a
deterministic tool before agent work, verifies, and commits on its own.

The run converges. Run it again on the same project and it does only what is
still off: rules already met are skipped, and rules the user declined are
recorded in the project and not proposed again.

**Assess mode** (`/stack-upgrade assess`): run §0 and §1 read-only, print the
rule table and the stage plan, stop.

## The reference template

The rulebook is not in this skill. It is the template repo, by default
`https://github.com/lttr/nuxt-template` (override with `--template`):

- `docs/decisions.md` says **what** to have and **why**. It is kept current by
  the template's own weekly routine.
- The template's files (`vite.config.ts`, `nuxt.config.ts`,
  `pnpm-workspace.yaml`, `eslint.config.mjs`, `.claude/`, `.vite-hooks/`, …)
  show **how**. Copy from them; never write those files from memory.
- Its pinned versions are a **known-good floor**, not the target. Targets
  are the latest stable releases resolved live. When latest breaks and the
  repair loop runs out, fall back to the template's versions.

`${CLAUDE_SKILL_DIR}/rules.md` is the catalog: one entry per rule with
how to check it, how to apply it, and its mode. It names no versions or
values. Those come from the template.

Get a fresh copy once per run:

```bash
REF=$(mktemp -d)/template
git clone --depth 1 <template-url> "$REF"     # or use the local path as is
```

## Prerequisites

- `vp` (Vite+) on PATH, `git`, `gh` (for release notes), Node.
- The project must be Nuxt 3 or newer. Nuxt 2 is a rewrite, not an upgrade:
  stop and say so.
- Not started by this skill: dev servers, databases, external services. A
  project that needs them for its gate must document how.

## Modes of a rule

Each rule in `rules.md` has a mode. It decides what the run does with a gap:

- **auto**: mechanical and low risk. Apply, verify, commit.
- **try**: apply, run the gate. Keep it if the gate is green and the diff is
  small and obviously right. Otherwise revert and turn it into a proposal.
- **propose**: a refactor or a decision that changes the project's character.
  Never applied without the user's go. This is the judgment call that stays
  with the user.

A rule also has an **applies-when** condition. A rule that doesn't apply is
`n/a`, not a gap. The template is a full app with Nuxt UI and a db layer; a
project without them doesn't get them added.

## Deviations: the memory that makes re-runs idempotent

The project's `docs/decisions.md` holds a section:

```md
## Deviations from the template

| Rule | What this project does instead | Why | Revisit when |
| ---- | ------------------------------ | --- | ------------ |
```

A rule listed there counts as met. Re-propose it only when its **Revisit
when** cell is now satisfied. When the user declines a proposal, add a row in
the same run, so the next run stays quiet about it. Create the file with just
this section if the project has none.

## 0. Preflight

1. `git status --short` must be empty. If not, stop and ask the user to
   commit or stash. Every stage commits on its own, and a dirty tree mixes
   the user's work into them.
2. Repo root, `git log --oneline -10` (commit style), the project's
   `CLAUDE.md` and `docs/decisions.md` if present.
3. `vp upgrade` (updates the global CLI; `vp migrate` later moves the project
   to this version).
4. Branch: if the repo uses PRs (a remote with open or past PRs), create
   `upgrade/<YYYY-MM-DD>`. Otherwise work on the current branch; commits are
   the review unit.
5. Fetch the template (above).
6. **Baseline gate.** Find the project's full gate: a `check:all` or
   `verify` script, else the `CLAUDE.md` one, else assemble one from
   `package.json` scripts (format/lint, typecheck, test, build). Run it and
   record what is already red. Pre-existing failures are not this run's
   fault, but a stage must not add new ones. If install itself fails, the
   project is in bad shape: note it and let stage 2 repair install first.

## 1. Assess

Walk every rule in `rules.md` and mark it **ok**, **gap**, **n/a** or
**deviation**. Then diff the template's `docs/decisions.md` against the
catalog: a decision there that no rule covers is a **new rule candidate**.
Treat it as `propose`, and in the final report suggest adding it to
`rules.md`.

Print a table grouped by stage: rule, status, mode, one-line evidence. In
assess mode, stop here.

## 2–8. Stages

Do the stages in this order. Each one runs the things later stages run
under: pnpm installs Vite+, Vite+ installs and checks Nuxt, Nuxt's version
decides which config flags exist, and the AI tooling describes commands that
must exist by then.

| Stage | Covers                                               | Deterministic tools                            |
| ----- | ---------------------------------------------------- | ---------------------------------------------- |
| 2     | Runtime and package manager (`rt.*`, `pm.*`)         | `vp install`                                   |
| 3     | Vite+ (`vp.*`)                                       | `vp migrate`, `vp toolchain`                   |
| 4     | Nuxt and its group (`nx.version`, `nx.major`)        | `vpx nuxt upgrade --dedupe`, official codemods |
| 5     | Other dependencies (`dep.*`)                         | `dep-scan.mjs`, `vp update`                    |
| 6     | Nuxt config and conventions (`nx.*`, `lib.*`)        | `vpx nuxt prepare`, `vp check --fix`           |
| 7     | Lint, types, tests, gates (`lt.*`, `ts.*`, `gate.*`) | `vp check --fix`, `vp config`                  |
| 8     | AI tooling (`ai.*`)                                  | copy from the template, then adapt             |

Per stage, loop:

1. Take the stage's gaps in `auto` and `try` mode.
2. **Deterministic first.** Run the tool the rule names. Read what it
   changed. Keep what it did, unless it contradicts a template decision or a
   deviation.
3. **Agent second.** Close what the tool left: fix type errors, adapt code to
   new APIs, port config from the template's file.
4. Run the gate. Repair. At most **3 verify cycles per stage**. On the third
   red, revert the stage's `try` rules (they become proposals), keep the
   `auto` ones if green without them, else stop the run and report. Don't
   pile further stages on a red one.
5. After any commit, re-read files the pre-commit hook may have rewritten.
6. Commit: one commit per stage, or per rule when a rule's diff stands alone
   (a codemod, a big rename). Conventional Commits, matching the repo's
   style: `build:` runtime/toolchain, `deps:` versions, `refactor:` code
   moves, `chore:` config, `docs:` docs.
7. If the project has `docs/decisions.md` or a `CLAUDE.md` that names a
   version, command or convention this stage changed, update it in the same
   commit. It must never disagree with the code.

### Stage 4: Nuxt majors

A new Nuxt **major** (3→4, 4→5 once stable) is its own stage and its own
commit series. Read the official upgrade guide, run the codemod it names, then
repair. If the project is on Nuxt 3 and old (no `app/` dir, Options API
everywhere, Nuxt 2-era modules), stop after the codemod and report what is
left rather than hand-rewriting the app.

### Stage 5: other dependencies

Reuse the procedure from `/maintenance:dependency-update` §1–§3 and §5–§6
(scan, release notes, deciding the shape, repair, verify and its bounds and
forbidden list) when that plugin is installed. Skip its branch, run note and
PR steps: this run owns those. Without the plugin, run `vp outdated`, read
release notes for every major, and bump in groups (a framework and its
first-party packages, a linter and its plugins, a test runner and its
adapters together).

Keep every release note you read in this stage and in stages 3 and 4: §9
reads them again.

## 9. New possibilities

Read the release notes from stages 3–5 again, with one question: **what does
the new version let this project do better?** Look for:

- a workaround, override or setting that a new default now makes
  unnecessary (deleting config is the best kind of change),
- a deprecation the project still uses,
- a new API or pattern that replaces code the project has.

Check only what the project actually uses. Every find is `propose`, with the
source link and the files it would touch.

## 10. Report and the user's decision

Print:

1. **Applied**: commit list, one line each.
2. **Gate**: before vs. after, including failures that were already red.
3. **Proposals**: numbered. Each with the rule or find, what it changes,
   rough size (files, risk), why it's worth it, source. Group by stage.
4. **Not possible**: what failed and why, what a human would have to do.
5. **New rule candidates** for `rules.md` (template decisions the catalog
   doesn't cover yet).
6. **Not verified**: what the gate can't see (runtime behaviour, visuals,
   deploy).

Then ask which proposals to do, as `**?**` questions. For each answer:

- **yes**: apply it as a `try` rule with the same loop and its own commit.
- **no**: add a row to **Deviations from the template** with the user's
  reason and a revisit condition, commit as `docs:`.
- **later**: do nothing; it comes up again next run.

Finish with `Run /commit …?` only if something is uncommitted. Otherwise say
the run is done and name the branch.
