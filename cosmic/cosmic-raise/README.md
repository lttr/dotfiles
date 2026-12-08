# cosmic-raise

Raises, checks and minimizes COSMIC windows by their Wayland app_id. It talks to the compositor directly over the `ext-foreign-toplevel-list`, `cosmic-toplevel-info`/`-management` and `ext-workspace` protocols. It replaced the Python `cosmic-ext-window-helper`, which spent about 0.3 s per call starting up and syncing state.

```sh
cosmic-raise [--contains] <app_id>               # raise the app, or cycle through its windows
cosmic-raise --is-focused [--contains] <app_id>  # exit 0 if one of its windows has focus
cosmic-raise --minimize-others                   # minimize all but the focused window
cosmic-raise --minimize-all                      # minimize everything ("show desktop")
```

`--contains` matches app_ids that contain the text, e.g. Chrome app windows named like `chrome-calendar.google.com__calendar_u_0_r-Default`. The minimize commands act only on the workspace that holds the focused window.

Exit codes: `0` ok, `1` not focused (`--is-focused`) or error, `2` usage, `10` no matching window. Callers launch the app on `10`.

## Speed

Raising an app with a single window takes about 2 ms. Everything that needs window state (cycling several windows, `--is-focused`, minimizing) takes about 300 ms, because COSMIC sends focus, minimized and workspace state only with its next batched toplevel-info update. "Focused" means the window has the activated state, which is unambiguous on one display.

## Install and rebuild

Bootstrap installs Rust and runs `cargo install --locked --path cosmic/cosmic-raise`. It reinstalls whenever a file in `src/` or the Cargo files is newer than `~/.cargo/bin/cosmic-raise`, so after editing, re-run bootstrap or run that command by hand.

`~/.cargo/bin` is on the session PATH (via `~/.profile`), so COSMIC shortcuts can call `cosmic-raise` by name. `browser-router.ts` adds it to PATH itself, since some GUI apps launch it with a minimal one.

## Callers

- `scripts/desktop/cosmic-panel-activate.sh`: Super+1..9 run-or-raise for panel favorites
- `scripts/shell/gcal.sh`: run-or-raise Google Calendar
- `scripts/desktop/browser-router.ts`: raises the browser after handing it URLs
- `cosmic/shortcuts/custom`: Super+Alt+B (minimize all but active) and Super+D (show desktop)
