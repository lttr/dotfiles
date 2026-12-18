#!/usr/bin/env bash
# Open a new terminal split (or tab) and either paste text at its prompt or run something in it.
#   t.sh paste [--new|--tab] <cwd>                      paste stdin at the shell prompt, don't run it
#   t.sh run   [--new|--tab] [--hold] <cwd>             run stdin as a shell command
#   t.sh run   [--new|--tab] [--hold] <cwd> -- cmd ...  run cmd with its args as given
#   t.sh read  <id> [extent]                            print a terminal's text (default: last_non_empty_output)
# By default an idle split in the current tab (a shell waiting at its prompt) is reused;
# --new forces a new split, --tab a new tab. --hold applies to new terminals only.
# Backend: kitty remote control; without it, the command goes to the clipboard.
set -euo pipefail

mode="${1:?mode required: paste|run|read}"; shift
case "$mode" in
  paste | run) ;;
  # extent: screen, all, last_cmd_output, last_non_empty_output, selection, ...
  read) exec kitty @ get-text --match "id:${1:?id required}" --extent "${2:-last_non_empty_output}" ;;
  *) echo "unknown mode $mode" >&2; exit 1 ;;
esac

type=window hold=() reuse=1
while [[ "${1:-}" == --?* ]]; do
  case "$1" in
    --tab) type=tab reuse= ;;
    --new) reuse= ;;
    --hold) hold=(--hold) ;;
    *) echo "unknown flag $1" >&2; exit 1 ;;
  esac
  shift
done
cwd="$(realpath -e "${1:?cwd required}")"; shift
argv=()
if [[ "${1:-}" == -- ]]; then shift; argv=("$@"); fi

if ((${#argv[@]})); then
  shell_cmd="$(printf '%q ' "${argv[@]}")"
  # A reused shell has its own environment; a Claude session must get this one's CLAUDE_CONFIG_DIR
  [[ "${argv[0]##*/}" == claude ]] && reuse=
else
  [[ -t 0 ]] && { echo "command expected on stdin or after --" >&2; exit 1; }
  argv=("${SHELL:-bash}" -c "$(cat)") # $(...) strips trailing newlines, so a paste never runs
  shell_cmd="${argv[2]}"
  [[ -n "$shell_cmd" ]] || { echo "empty stdin" >&2; exit 1; }
fi

if ! kitty @ ls >/dev/null 2>&1; then
  printf 'cd %q && %s' "$cwd" "$shell_cmd" | wl-copy
  echo "no terminal remote control; copied the command to the clipboard"
  exit 0
fi

paste() { printf '%s' "$2" | kitty @ send-text --match "id:$1" --bracketed-paste=enable --stdin; }

# An idle split: another window in this tab whose shell waits at its prompt (needs shell
# integration; without it nothing counts as idle and a new split opens). Prints "<id>\t<cwd>".
idle_split() {
  kitty @ ls | jq -r --argjson self "${KITTY_WINDOW_ID:-0}" '
    [.[].tabs[] | select(any(.windows[]; .id == $self)) | .windows[]
     | select(.id != $self and .at_prompt)]
    | first // empty | "\(.id)\t\(.cwd)"'
}

if [[ -n "$reuse" ]] && IFS=$'\t' read -r id wcwd < <(idle_split); then
  [[ "$cwd" == "$wcwd" ]] || shell_cmd="cd $(printf '%q' "$cwd") && $shell_cmd"
  kitty @ send-key --match "id:$id" ctrl+e ctrl+u # clear anything half-typed
  paste "$id" "$shell_cmd"
  if [[ "$mode" == run ]]; then
    kitty @ send-key --match "id:$id" enter
    echo "running in existing split $id"
  else
    echo "pasted into existing split $id"
  fi
  exit 0
fi

launch=(kitty @ launch --type "$type" --cwd "$cwd")
# Open next to this session, not in whatever tab the user happens to have focused
[[ -n "${KITTY_WINDOW_ID:-}" ]] && launch+=(--match "window_id:$KITTY_WINDOW_ID")
# Keep work and personal Claude configs apart in nested sessions
[[ -n "${CLAUDE_CONFIG_DIR:-}" ]] && launch+=(--env "CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR")

if [[ "$mode" == run ]]; then
  id="$("${launch[@]}" "${hold[@]}" "${argv[@]}")"
  echo "running in new $type $id"
else
  id="$("${launch[@]}")"
  for _ in $(seq 50); do # wait for the shell prompt; after 5 s paste anyway
    [[ "$(kitty @ ls --match "id:$id" | jq '.[0].tabs[0].windows[0].at_prompt')" == true ]] && break
    sleep 0.1
  done
  paste "$id" "$shell_cmd"
  echo "pasted into new $type $id"
fi
