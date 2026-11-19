---
name: ks
description: Start the next Claude Code session in a new kitty split, seeded with the context of the ticket, spec, plan or intent just created in this session. Use when the user says "ks", "kick off the next session", "run the next session", "start a session for this ticket/plan", or wants the follow-up work picked up in a fresh session.
---

# Kick off the next session

Open a kitty split running `claude` with a short kickoff prompt that points at the artifacts this session produced. The new session reads them itself; the prompt only says where to look and what to do first.

## Workflow

1. **Collect the handover** from this conversation, verifying each exists:
   - Ticket number and title (if any).
   - The `.aiwork/` folder and its files (intent, spec, plan, tickets/), as repo-relative paths.
   - Scratch state the next session can reuse (worktrees, local run output), with paths.
   - The first step: usually the plan's open questions, or the first `not-started` ticket. Take it from the artifact, don't invent one.
2. **Pick the cwd**: the repo the work happens in (where `.aiwork/` lives).
3. **Name the session**: `<ticket> <short slug>`, e.g. `278587 stable refresh PRs`; slug only when there's no ticket.
4. **Write the prompt**: 2–4 sentences. Ticket with title, "read X and Y first", the first step, scratch paths. No findings or plan content copied in; the artifacts are the context. If something the next session needs isn't written down yet, write it into the artifact first, not into the prompt.
5. **Launch**, prompt verbatim in a quoted heredoc:

```bash
$CLAUDE_SKILL_DIR/ks.sh <cwd> "<session name>" <<'PROMPT'
<prompt>
PROMPT
```

6. Report the window id and session name in one line.

## Rules

- The script passes this session's `CLAUDE_CONFIG_DIR` to the new session, so a work session stays on the work config. Never read or forward other environment variables (API keys, tokens).
- Launch without asking when the user invoked `/ks` or said to run it. If the target (cwd, which artifacts) is ambiguous, ask first.
- The new session follows its own permission mode. Don't add `--permission-mode` or skip-permission flags unless the user asks.
- If kitty remote control is unavailable, the script copies the full command to the clipboard; tell the user to paste it with ctrl+shift+v.
