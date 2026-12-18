---
name: t
description: Open a terminal split or tab with a pasted command, a program, or a new Claude Code session, and read its output back. Use when the user says "t", "fork", "in a terminal", "in a split", "new tab", or when handing over a multi-line shell command.
---

# Handing off to a new terminal

The user wants something in a new terminal next to this session. Work out from the conversation and their hint what that is, open it, and report in one line.

## Decide

Ask what the user will do in that terminal, then pick the smallest setup that gets them there. Common cases:

- **Run a command themselves**: it changes state, needs sudo, a login or their judgment, or is long and multi-line. Paste it, don't run it.
- **Look at or edit something**: open the file in `nvim`, a diff, a git TUI, rendered markdown, a pager on a log.
- **Continue the work in a new agent**: start `claude` (see below). Fork this session when the new one needs this conversation's context; kick off fresh when the context is already in files.
- **Watch something**: a dev server, a test watcher, a log tail, `watch` on a status command.
- **Work interactively**: a REPL or DB shell already pointed at the right thing, an ssh session, a file manager at a path.

These are examples, not a menu. Combine them when that's what's needed. If two readings are equally likely, ask one short question.

## Open

```bash
# Paste at the prompt; nothing runs until the user presses Enter
$CLAUDE_SKILL_DIR/t.sh paste [--new|--tab] <cwd> <<'EOF'
<command>
EOF

# Run a shell command (pipes ok)
$CLAUDE_SKILL_DIR/t.sh run [--new|--tab] [--hold] <cwd> <<'EOF'
<command>
EOF

# Run a program with exact args, no shell quoting to worry about
$CLAUDE_SKILL_DIR/t.sh run [--new|--tab] [--hold] <cwd> -- <program> <args...>
```

- `<cwd>` is where the thing belongs: the file's directory, the repo, the project. It must exist.
- Payload goes in a quoted heredoc. If it contains a line `EOF`, use another delimiter. Paste exactly what the user should run, with no placeholders to edit.
- **Where it lands.** If this session's tab has a split with a shell waiting at its prompt, that split is reused: the command is typed there (after `cd <cwd> &&` when needed), so it runs in the user's shell, lands in their history, and the split stays open. Otherwise a new split opens in this session's tab. `--new` forces a new split (when the thing should sit next to what's already open, or the user asks); `--tab` opens a tab (when the user asks, or for something long-lived they'll keep around). A `claude` program always gets a new terminal.
- **New terminals close when a `run` command exits.** `--hold` leaves a shell open afterwards; use it for anything that prints and exits. It has no effect on a reused split.
- A command that changes state is always `paste`, never `run`.

Both modes print the terminal's id. Keep it: you can read that terminal later.

## Read back

```bash
$CLAUDE_SKILL_DIR/t.sh read <id> [extent]
```

Extent defaults to `last_non_empty_output` (output of the last command that printed something). Others: `last_cmd_output`, `screen`, `all` (with scrollback), `selection` (what the user highlighted). The command-output extents only work where the command ran at a shell prompt: a pasted command or a reused split. For a `run` in a new terminal, launch with `--hold` and read `screen` or `all`.

Read back when the user says "done", "check it", "what does it say", or after a pasted command they ran; don't poll a terminal while they work in it.

## Starting a Claude session

Fork: a copy of this conversation under a new session id; this session stays untouched. The copy holds history up to roughly the last completed turn. The cwd must be `"$PWD"`, since sessions are looked up by project directory.

```bash
$CLAUDE_SKILL_DIR/t.sh run [--tab] "$PWD" -- claude --permission-mode auto --resume "$CLAUDE_CODE_SESSION_ID" --fork-session ["<opening prompt>"]
```

Fresh: a new session with a kickoff prompt.

```bash
$CLAUDE_SKILL_DIR/t.sh run [--tab] <repo> -- claude --permission-mode auto -n "<ticket> <slug>" "$(cat <<'EOF'
<prompt>
EOF
)"
```

The kickoff prompt is 2-4 sentences pointing at what this session produced: ticket number and title, the files to read first (`.aiwork/` intent, spec, plan, tickets), reusable scratch state, and the first step taken from those files. Don't copy findings into the prompt. If something is missing from the files, write it there first.

## Handover or terminal delegation

Work out which of the two a new Claude session is before writing its prompt.

**Handover** is the default. The user moves into the new session and works there; this session is finished and may be closed. The prompt carries only the work, with no restrictions. Don't watch or read that session unless asked.

**Terminal delegation** is when the user stays here and asks this session to run the work in terminals, usually several pieces in series or in parallel ("run these", "tell me when they're done"). This session starts the terminal workers, watches them and reports, so the user can ignore them until one needs a human.

A terminal worker is a full Claude session in its own tab or split that the user can step into. It is not a subagent (Agent tool, returns only a summary) and not a background agent (`claude --bg`, listed in `claude agents`); this skill starts neither.

- If the user hasn't said whether to continue on your own after each piece or wait for them, ask before starting.
- When a worker stops, `read <id> screen`. If it waits on a question or a permission prompt, tell the user at once and name the tab. Otherwise report in a few lines. Nothing signals a stop, so watch with a background loop until the screen stops changing.
- Results belong in files; don't pull worker transcripts in here.
- Tell a worker its role (one piece of several, don't start sessions on its own) in its prompt only, never in project files. A fork inherits this skill, so say it there too.
- If the user steps into a worker and takes over, it becomes a handover: stop watching it.

## Environment

- Needs kitty with remote control (`kitty @`), shell integration (for split reuse and command-output extents) and `jq`. The script is the only kitty-specific part; if remote control is unavailable it copies an equivalent `cd ... && <command>` to the clipboard (`wl-copy`), and you tell the user to paste it.
- Programs you open must be installed; check with `command -v` if unsure.
- The script forwards `CLAUDE_CONFIG_DIR` to new terminals so nested Claude sessions keep the same config. Never read or forward other environment variables.
