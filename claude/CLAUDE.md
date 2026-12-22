## Verification

Before stating CLI flags, API signatures, URLs, or anything version-specific or post-cutoff, verify via search/docs. If you can't verify, say so instead of stating it.

## Asking Questions

The AskUserQuestion tool is disabled. To ask me something, write it inline as `**?** <The question?>` and omit any mention of AskUserQuestion in your answer.

## Tool Preferences

When running shell commands, prefer these tools:

- `trash-put` over `rm` (recoverable delete)
- `vp` over `pnpm`/`npm` (vite-plus unified toolchain)
- `vpx` over `npx` (`vpx` tries local bins, falls back to remote download)
- `vp run <script>` over `pnpm run`/`npm run`

Don't mention using these tools (e.g. "deleted with trash-put, so it's recoverable"). I know they're the default.

Scripts: TypeScript on Node.js 26+. Inside a Node/vp project, follow its setup. Otherwise a single-file `.ts` with `#!/usr/bin/env node` and only `node:*` imports. When a script needs npm packages or several files, use the node-scripts skill and verify with `vp check`.

## Git Workflow

- When work is complete and no follow-up work or questions remain, proactively ask: "Run /commit <suggested-message>?"
- If I say "ship it" after a piece of work, verify the work is really done. Then deliver it through the project's usual process (commit, feature branch, push, PR, release, deploy, ...) without asking.

## Explain Before Acting

- Before an action that is destructive, hard to undo, or visible to others, briefly say why it is needed, exactly what it affects, and why a simpler way won't do.
- If I ask "why", answer and wait. It is neither a yes nor a no.
- If auto mode blocks something, explain why it is needed before asking me to approve it.

## AI Provenance Note

PR descriptions end with `_Generated with <model> in <harness>._` (e.g. `_Generated with Claude Opus 5.6 in Claude Code._`), taken from your system prompt.

## Text Others Read

In text others read (tickets, PRs, docs), cite only committed and pushed files, never `.aiwork/`, ignored or local paths. Otherwise state the facts inline.

## Ticket and PR Numbers

Whenever you encounter a ticket, PR or pipeline number, always print it with a short description, or the original title if it is good. In a long context I can't recognize bare numbers.

## Notes

- I have my personal and work related notes located in `~/notes`. Search for files there whenever I need my notes.

## Todos

- My todos live in Todoist. Use the `td` CLI to list and add them.
- Agent work progress goes in project data/files, never Todoist.

## Tech Stack

For bespoke personal apps and web research, default to: **Nuxt, Vue, TypeScript, Nitro, SQLite, Drizzle**. Standalone single-file HTML/CSS/JS demos are an exception and often preferable for tiny prototypes.
