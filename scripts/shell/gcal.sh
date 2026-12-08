#!/usr/bin/env bash
# Run-or-raise Google Calendar in a chromeless Chrome app window.
set -uo pipefail

URL="https://calendar.google.com/calendar/u/0/r"

# Chrome names app windows after the URL, e.g. chrome-calendar.google.com__...-Default
cosmic-raise --contains calendar.google.com
[[ $? -eq 10 ]] || exit 0

exec google-chrome-stable \
  --profile-directory=Default \
  --app="$URL" \
  --window-size=1200,840 >/dev/null 2>&1
