#!/usr/bin/env bash
# Start a new Claude Code session in a kitty split with the kickoff prompt from stdin.
# The session gets this session's CLAUDE_CONFIG_DIR, so work and personal configs don't mix.
# Usage: ks.sh <cwd> <session-name> <<'PROMPT' ... PROMPT
set -euo pipefail

cwd="${1:?cwd required}"
name="${2:?session name required}"
prompt="$(cat)"
[[ -n "$prompt" ]] || { echo "empty prompt" >&2; exit 1; }

env_args=()
[[ -n "${CLAUDE_CONFIG_DIR:-}" ]] && env_args=(--env "CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR")

if ! kitty @ ls >/dev/null 2>&1; then
  printf 'cd %q && claude -n %q %q' "$cwd" "$name" "$prompt" | wl-copy
  echo "kitty remote control unavailable; copied the command to the clipboard"
  exit 0
fi

id="$(kitty @ launch --type window --cwd "$cwd" "${env_args[@]}" claude -n "$name" "$prompt")"
echo "started session \"$name\" in kitty window $id (config: ${CLAUDE_CONFIG_DIR:-default})"
