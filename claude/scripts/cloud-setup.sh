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
# The Claude session's shell reads neither this PATH nor ~/.bashrc, so link
# the shims (vp, vpx, node, pnpm, …) into ~/.local/bin, which is on its PATH
# ahead of the image's /opt/node22/bin.
mkdir -p "$HOME/.local/bin"
ln -sf "$HOME"/.local/share/vite-plus/bin/* "$HOME/.local/bin/"
node_major=26
vp env default "$node_major"
vp env default pnpm@12

# Fail setup now if the session would start without the toolchain: the
# links must exist and the node shim must resolve to the default above.
# (Whether ~/.local/bin wins on the session's PATH can't be checked from
# here; it does on the current image, ahead of /opt/node22/bin.)
for bin in vp vpx node pnpm; do
  if [[ ! -x "$HOME/.local/bin/$bin" ]]; then
    echo "cloud-setup: $bin is missing from ~/.local/bin" >&2
    exit 1
  fi
done
node_version="$(cd / && "$HOME/.local/bin/node" -v)"
if [[ "$node_version" != "v$node_major".* ]]; then
  echo "cloud-setup: expected Node $node_major from the vp shim, got $node_version" >&2
  exit 1
fi
echo "cloud-setup: vp $("$HOME/.local/bin/vp" --version 2>/dev/null | head -1), node $node_version"
# No `vp env install` here: run bare, it ignores these defaults and installs
# only a project's pin, so outside a repo it exits 1 and set -e aborts the
# script. Nothing needs it, since the shims download on first use.

# The setup script runs in the environment's cwd (/home/user), not inside the
# checkout, so look for the cloned repos there as well as in the current repo.
# The plugins below come from their .claude/settings.json files.
repo="$(git rev-parse --show-toplevel 2>/dev/null || true)"
settings_files=()
for f in ${repo:+"$repo/.claude/settings.json"} "$PWD"/*/.claude/settings.json /home/user/*/.claude/settings.json; do
  [[ -f "$f" ]] && settings_files+=("$(realpath "$f")")
done
mapfile -t settings_files < <(printf '%s\n' "${settings_files[@]}" | sort -u | sed '/^$/d')
echo "cloud-setup: cwd=$PWD repo=${repo:-none} settings=${settings_files[*]:-none}"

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

# Claude Code plugins: the marketplaces and plugins declared in the repos'
# .claude/settings.json files. node reads the JSON, since jq may be absent.
# User scope, so installing writes nothing into the checkouts.
if [[ ${#settings_files[@]} -eq 0 ]]; then
  echo "cloud-setup: no .claude/settings.json found, skipping plugins"
  exit 0
fi

read_settings() {
  node -e '
    const [key, ...files] = process.argv.slice(1);
    const out = new Set();
    for (const f of files) {
      const s = require(f);
      if (key === "marketplaces") {
        for (const m of Object.values(s.extraKnownMarketplaces ?? {})) out.add(m.source.repo);
      } else {
        for (const [p, on] of Object.entries(s.enabledPlugins ?? {})) if (on) out.add(p);
      }
    }
    console.log([...out].join(" "));
  ' "$1" "${settings_files[@]}"
}

for marketplace in $(read_settings marketplaces); do
  claude plugin marketplace add "$marketplace"
done
claude plugin marketplace update

for plugin in $(read_settings plugins); do
  claude plugin install --scope user "$plugin"
done
