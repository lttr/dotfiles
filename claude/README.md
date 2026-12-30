# Claude Code config

`settings.json` trims features I rarely use to keep the startup context small
(Opus ~8k tokens instead of ~12k with no settings loaded, Sonnet ~17k instead of ~24k). Each section says how to turn a feature back on.

Token numbers are from `claude -p "/context"` with one setting changed at a time.

## Enable for one session

`claude --settings '{...}'`. If a user-settings `false` can't be overridden (e.g. `enableArtifact`),
add `--setting-sources ""` (drops the whole config).

`claude-artifact` (aliases `cla`, `art`, in `functions`) keeps the config and turns artifacts and
claude.ai connectors on: it drops the user source and passes a copy of `settings.json` with
`enableArtifact: true` and `disableClaudeAiConnectors: false`, and without
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, which would keep artifacts off.

## Context savers

### Auto-compact

- I don't use autocompact anyways, I strive to keep the context window small for all work
- `autoCompactEnabled: false` frees the 33k autocompact buffer (only a 3k compact buffer remains)
- Enable: `autoCompactEnabled: true`

### Auto memory

- I don't like saving things to memory which is hidden somewhere. Better to use CLAUDE.md or skills or rule files.
- `autoMemoryEnabled: false` removes ~0.7k from the system prompt (~4k on Sonnet)
- Enable: `autoMemoryEnabled: true`

### Workflows

- Workflows are fine, but I only need it from time to time.
- `enableWorkflows: false` removes ~1.9k of tool definitions
- Enable: `enableWorkflows: true`; also `workflowKeywordTriggerEnabled: true` to trigger by keyword
- `skipWorkflowUsageWarning` only silences the usage notice

### claude.ai connectors

- Claude.ai connectors are focused on docs/calendar/email type of work, don't need it in Claude Code usually.
- `disableClaudeAiConnectors: true` removes the Gmail/Calendar/Drive/Docs MCP tools (all deferred, so no startup context saved)
- Enable: `disableClaudeAiConnectors: false`

### claude.ai sync

- `syncClaudeAiSkills` / `syncClaudeAiPlugins: false` keep skills and plugins from claude.ai out
- Enable: set either one to `true`

### Skill listing

- `skillOverrides`: `on` / `name-only` / `user-invocable-only` / `off` per skill (does not apply to plugin skills)
- Own skills: `disable-model-invocation: true` in the frontmatter makes them slash-only
- No `skillListing*` caps: truncated descriptions hurt auto-invocation, and trimmed tokens
  move into the Skill tool description anyway, so the net savings are small

## Denied tools

- I don't see a big benefit in using AskUserQuestion tool. Longer questions are
  clunky. I'm fine with simple convention in CLAUDE.md for prefixing the agent's
  questions with "? ".
- Loop is very fun feature, but in practice I rarely use it.

A tool in `permissions.deny` is removed from the tool list, not just blocked.
To enable one, remove it from `deny`, plus the extra steps listed below.

| Tool(s) | Feature | Also needed to enable |
|---|---|---|
| `AskUserQuestion` | Multiple-choice questions | Drop the "Asking Questions" section in `CLAUDE.md` |
| `EnterPlanMode`, `ExitPlanMode` | Plan mode | — |
| `CronCreate`, `CronDelete`, `CronList` | Scheduled prompts | `skillOverrides.schedule: "on"` |
| `ScheduleWakeup` (~1.7k) | `/loop` self-pacing | `skillOverrides.loop: "on"` |
| `ReportFindings` (~0.8k) | Structured `/code-review` output | Without it, findings come back as text |
| `NotebookEdit` | Jupyter editing | — |
| `PushNotification` | Push notifications | `preferredNotifChannel` (currently `notifications_disabled`) |

## Other opt-outs

| Setting | Enable with |
|---|---|
| `enableArtifact: false` | `true`, or `claude-artifact` for one session |
| `disableRemoteControl: true` | `false`; `remoteControlAtStartup: true` to start it automatically |
| `promptSuggestionEnabled: false` | `true` |
| `awaySummaryEnabled: false` | `true` |
| `spinnerTipsEnabled: false` | `true` |
| `showTurnDuration: false` | `true` |
| `terminalProgressBarEnabled: false` | `true` |
| `feedbackDrafts: "off"` | remove the key |

## Telemetry and nonessential traffic

Set in `env`. To turn one back on, remove the variable: for some of them `0` still counts as set.

| Variable | Turns off |
|---|---|
| `DISABLE_TELEMETRY` | Usage metrics, feature flags |
| `DISABLE_ERROR_REPORTING` | Error reports |
| `DISABLE_FEEDBACK_COMMAND` | `/feedback`, `/bug`, `/share` |
| `CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY` | Session quality surveys |
| `CLAUDE_CODE_DISABLE_FEATURE_FLAGS` | Feature flags |
| `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | All of the above, plus auto-updates, release notes, the PR status badge, the fast mode check and artifacts |

- Claude Code no longer updates itself: run `claude update`.
- Without feature flags some features are missing, such as `/restart`, `/skill-doctor`, `/import`,
  ultrareview and the effort shortcuts. Full list:
  https://code.claude.com/docs/en/env-vars#features-that-need-feature-flag-fetching

## Measure

```sh
claude -p "/context"                                    # current config
claude -p "/context" --setting-sources ""               # no settings files
claude -p "/context" --settings '{"enableWorkflows":true}'  # one change
```

Print mode doesn't load interactive-only tools (`AskUserQuestion`, plan mode), so an
interactive `/context` shows higher numbers.

## Lean session

`claude-lean` (in `functions`) starts Claude Code with none of my config: no settings files, `CLAUDE.md`,
skills, plugins or hooks. Pass the plugin under test with `--plugin-dir`. It keeps only what cuts context:

- `--tools Read,Edit,Write,Glob,Grep,Bash,Skill,ToolSearch`: −5.7k. Replaces the deny list and
  `enableWorkflows: false`, which add nothing on top. `LEAN_TOOLS=...,Agent` adds subagents (~1.1k).
- `lean-settings.json`: built-in skills `off` (~1.6k for the ones in `skillOverrides` above),
  claude.ai connectors off (~3k when they load in time), auto memory off (~0.7k), artifacts off,
  no autocompact buffer. Also the "Other opt-outs" above, except `showTurnDuration` (turn duration stays on).

The first request is ~7.1k tokens; with no settings files it's ~19k. Permissions use the default mode, so new tools ask first.

`/context` only estimates its categories ("System tools" is what's left over), so it shows
`skillOverrides` saving nothing. Measure the real first request instead:

```sh
claude-lean -p 'Say ok' --output-format stream-json --verbose |
  jq 'select(.type=="assistant") | .message.usage | .input_tokens + .cache_creation_input_tokens + .cache_read_input_tokens' | head -1
```
