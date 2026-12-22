---
status: agent-done
verified: [checks, behaviour]
references:
  - https://code.claude.com/docs/en/auto-mode-config.md
  - https://code.claude.com/docs/en/permission-modes.md
---

# Spec: replace damage control with a taught auto mode

## Problem

Interactive Claude Code sessions run in auto mode, and the damage control hooks run on top of it. A hook block fires before the auto mode classifier sees the command, so context never counts: deleting a temp folder gets the same answer as deleting real work.

Transcripts from late July to 2026-12-22 show:

| Guard | Events | Outcome |
| --- | --- | --- |
| Damage control prompts | 209 | 200 approved (95.7%), 9 rejected |
| Damage control hard blocks | 279 | Claude nearly always rerouted without asking |
| Auto mode blocks | 221 | 143 in main sessions, 78 in subagents |
| Headless refusals | 441 | 335 of them from `session-title.sh` |

- 150 of the 279 hard blocks were forceful `rm`, over half on temp or variable paths.
- Text matching is easy to pass by accident (`kill -KILL` after `pkill -9` was blocked) and matches harmless text.
- A block can lead to something worse: after a container removal was blocked, Claude ran a broad `docker container prune`.
- When the user stopped an action, the missing piece was often the reason for it, the scope, or a simpler way.
- `session-title.sh` asks Haiku for a two-word name, but 113 of 3,296 runs used tools and six edited files or ran `git clone`/`git commit`.

## Decisions

1. **Remove damage control completely.** Auto mode judges actions in context. No deterministic core stays, because Claude can reach the same result with other wording.
2. **Teach auto mode** through `autoMode` in `claude/settings.json`. Every list keeps `"$defaults"`.
3. **Teach Claude to explain itself** in `claude/CLAUDE.md`. The documented classifier inputs are user messages, `CLAUDE.md` and tool calls. Claude's own explanations are not listed, so the "why" has to come from Claude.
4. **No `--no-verify` line in `CLAUDE.md`.** The `soft_deny` rule covers it.
5. **Keep the `permissions.deny` and `permissions.ask` rules** as a cheap guard against catastrophic accidents.
6. **Session naming gets no tools.**

## Changes

### `claude/settings.json`

- Remove the three damage control hook entries (two `PreToolUse`, one `PostToolUse`).
- Add `autoMode.soft_deny`. These block unless the user's message specifically asks for the action:
  - changing `.env` files
  - remote cleanup beyond what the user named or the session created
  - skipping git hooks (`--no-verify`)
  - rewriting git history
  - deleting Docker volumes, or any Docker prune
- Add `autoMode.allow`:
  - deleting temp files the session created
  - read-only git, PR, pipeline and work item queries that print no credentials
  - shipping or deploying the current project when the user says "ship it" or asks for it

### `claude/CLAUDE.md`

Add "Explain Before Acting": give the reason, the scope and why a simpler way won't do before risky actions; answer "why" and wait; explain a blocked action before asking for approval.

### `claude/hooks/`

- Delete `damage-control/`.
- `session-title.sh`: add `--safe-mode --tools ""` to the `claude -p` call, and move the naming instruction to a system prompt with the user's text in `<request>` tags.
- `auto-allow-claude-paths.ts`: drop the comment about damage control.

## Accepted trade-offs

- Auto mode is a model's judgment and will sometimes be wrong in both directions.
- `trash-put` becomes an instruction only, so a wrongly approved `rm` is permanent.
- `.env` changes no longer always prompt. Auto mode blocks them unless the user asked.
- Sessions outside auto mode lose the damage control checks and rely on normal permission prompts.

## Out of scope

- Making auto mode the default for headless runs. Pass `--permission-mode auto` only to runs that need to do work.
- Sandboxing, which is the real protection for files that must never be readable.

## Verification

- `claude auto-mode config` lists the custom rules next to the defaults.
- `claude auto-mode critique` reports no serious problem with the wording.
- `vp check` passes.
- No reference to `damage-control` remains outside `.aiwork/`.
- The title call returns a name and uses no tools for a prompt that asks for file edits.

## Rollback

Restore `claude/hooks/damage-control/` and the hook entries in `claude/settings.json` from git history.
