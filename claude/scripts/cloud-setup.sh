#!/usr/bin/env bash
# Set up a fresh Claude Code web (cloud) container for the repo it runs in.
# Project dependencies are left to the repo, e.g. a SessionStart hook.
# Use as the environment's setup script:
#   curl -fsSL https://raw.githubusercontent.com/lttr/dotfiles/master/claude/scripts/cloud-setup.sh | bash
set -euo pipefail

# Vite+ toolchain (vp, vpx) with its managed node and pnpm shims, defaulting
# to Node.js 26 and pnpm 12. A project's own pins (.node-version,
# packageManager) still win inside it; the shims download any version on
# first use. The installer adds its bin dir to ~/.bashrc for later sessions;
# this script needs it on PATH now.
curl -fsSL https://vite.plus | VP_NODE_MANAGER=yes VP_PM_MANAGER=yes bash
export PATH="$HOME/.local/share/vite-plus/bin:$PATH"
vp env default 26
vp env default pnpm@12
# No `vp env install` here: run bare, it ignores these defaults and installs
# only a project's pin, so outside a repo it exits 1 and set -e aborts the
# script. Nothing needs it, since the shims download on first use.

# The repo's checkout, if the script runs inside one; the plugins below come
# from its settings.json.
repo="$(git rev-parse --show-toplevel 2>/dev/null || true)"
echo "cloud-setup: cwd=$PWD repo=${repo:-none}"

# playwright-cli (vp global) drives the browser for the run/verify skills.
# Its default browser is the system Chrome, which the container lacks;
# browserName "chromium" without a channel selects Playwright's own build.
# chromiumSandbox off: the container runs as root, and Chromium refuses to
# start its sandbox as root.
vp install -g @playwright/cli
mkdir -p ~/.playwright
cat > ~/.playwright/cli.config.json <<JSON
{ "outputDir": "$HOME/.playwright/output", "browser": { "browserName": "chromium", "launchOptions": { "chromiumSandbox": false } } }
JSON
playwright-cli install-browser chromium

# Claude Code plugins: the marketplaces and plugins declared in
# the repo's .claude/settings.json. node reads the JSON, since jq may be absent.
settings="$repo/.claude/settings.json"
if [[ -z "$repo" || ! -f "$settings" ]]; then
  echo "cloud-setup: no .claude/settings.json found, skipping plugins"
  exit 0
fi

marketplaces="$(node -p "
  Object.values(require('$settings').extraKnownMarketplaces ?? {})
    .map((m) => m.source.repo)
    .join(' ')
")"

plugins="$(node -p "
  Object.keys(require('$settings').enabledPlugins ?? {})
    .join(' ')
")"

for repo in $marketplaces; do
  claude plugin marketplace add "$repo"
done
claude plugin marketplace update

for plugin in $plugins; do
  claude plugin install --scope project "$plugin"
done
