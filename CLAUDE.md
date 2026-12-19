# CLAUDE.md

Personal dotfiles for PopOS/Ubuntu. Deployed via symlinks.

## Layout

- `zshrc`/`zshenv`/`aliases`/`functions` - shell config
- `kitty.conf`, `gitconfig`, `nvim/`, `atuin/`, `ranger/` - tool configs
- `firefox/` - `user.js` + `chrome/userContent.css` (dark `file://` folder listings), symlinked into the default Firefox profile by bootstrap
- `bootstrap/` - Deno-based installer (TS tasks under `configuration/`)
- `claude/` - Claude Code config (agents, skills, hooks, output-styles, scripts)
- `scripts/<category>/` - utility scripts (shell/, git/, dev/, graphics/, ...)
- `cosmic/` - COSMIC desktop config; see `cosmic/dock-gray-icons.md` for the grayscale panel-icon setup. `cosmic/cosmic-raise/` is the Rust window tool (raise, focus check, minimize) behind Super+1..9 and other shortcuts; installed by bootstrap, see its README

## Workflow

- Install: `install.sh` (bootstrap + symlinks), `symlinks.sh` (symlinks only)
- Edit in `~/dotfiles`, not symlinked locations. Reload: new shell or `source ~/dotfiles/zshrc`
- `scripts/<category>/*.{sh,ts,js}` auto-symlinked to `~/bin`
- TypeScript in `scripts/` and `claude/` runs on Node 26 (`#!/usr/bin/env node`), shared helpers in `scripts/lib/`. The only npm dependency is `@anthropic-ai/sdk` (`vp install` once per machine). After any change to a `.ts` file, run `vp check` in `~/dotfiles` and fix every error. See the node-scripts skill

## Deps

Zsh + antidote, Kitty, Neovim, fzf, ripgrep, fd, eza, zoxide, atuin, Node (via vp), Deno (bootstrap only).
