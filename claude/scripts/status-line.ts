#!/usr/bin/env node

import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { basename } from "node:path";
import { homedir } from "node:os";

type Host = "azdo" | "github";
type Pr = { number: number; url: string; isDraft: boolean };
type PrCache = { checkedAt?: number; startedAt?: number; pr?: Pr | null; error?: string | null };
type StatusInput = { workspace?: { current_dir?: string } };

const PR_TTL_MS = 60_000;
const PR_REFRESH_TIMEOUT_MS = 30_000;

/** Run a command and return its stdout. Throws on failure or timeout. */
function run(cmd: string, args: string[], timeout = PR_REFRESH_TIMEOUT_MS): string {
  return execFileSync(cmd, args, {
    encoding: "utf8",
    timeout,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function git(args: string[]): string | null {
  try {
    return run("git", args, 2000).trim();
  } catch {
    return null;
  }
}

/** Current branch and absolute common git dir, or null outside a repo. */
function getGitInfo(): { branch: string; gitDir: string } | null {
  const out = git([
    "rev-parse",
    "--abbrev-ref",
    "HEAD",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  const [branch, gitDir] = out?.split("\n") ?? [];
  return branch && gitDir ? { branch, gitDir } : null;
}

function colorize(text: string, color: string): string {
  return `${color}${text}\x1b[0m`;
}

function azdoWebRepoUrl(remote: string | null): string | null {
  if (!remote) return null;
  const ssh = remote.match(
    /^(?:ssh:\/\/)?git@ssh\.dev\.azure\.com(?::v3|:22\/v3)\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?$/,
  );
  if (ssh) return `https://dev.azure.com/${ssh[1]}/${ssh[2]}/_git/${ssh[3]}`;
  const vsSsh = remote.match(
    /^(?:ssh:\/\/)?([^@]+)@vs-ssh\.visualstudio\.com(?::v3|:22\/v3)\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?$/,
  );
  if (vsSsh) return `https://dev.azure.com/${vsSsh[2]}/${vsSsh[3]}/_git/${vsSsh[4]}`;
  const https = remote.match(
    /^https:\/\/(?:[^@/]+@)?((?:dev\.azure\.com|[^/]+\.visualstudio\.com)\/.+?)(?:\.git)?\/?$/,
  );
  if (https) return `https://${https[1]}`;
  return null;
}

function prHost(remote: string | null): Host | null {
  if (!remote) return null;
  if (azdoWebRepoUrl(remote)) return "azdo";
  if (/github\.com[:/]/.test(remote)) return "github";
  return null;
}

function readJson(file: string): PrCache | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as PrCache;
  } catch {
    return null;
  }
}

function writeJsonAtomic(file: string, data: PrCache): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data));
  renameSync(tmp, file);
}

function fetchAzdoPr(branch: string, remote: string): Pr | null {
  type AzdoPr = { pullRequestId: number; isDraft?: boolean };
  const found = (
    JSON.parse(
      run("az", [
        "repos",
        "pr",
        "list",
        "--detect",
        "true",
        "--source-branch",
        branch,
        "--status",
        "active",
        "--top",
        "5",
        "-o",
        "json",
      ]),
    ) as AzdoPr[]
  )[0];
  if (!found) return null;
  return {
    number: found.pullRequestId,
    url: `${azdoWebRepoUrl(remote)}/pullrequest/${found.pullRequestId}`,
    isDraft: !!found.isDraft,
  };
}

function fetchGithubPr(branch: string): Pr | null {
  let found: { number: number; url: string; isDraft?: boolean; state: string };
  try {
    found = JSON.parse(
      run("gh", ["pr", "view", branch, "--json", "number,url,isDraft,state"]),
    ) as typeof found;
  } catch (e) {
    if (/no pull requests found/i.test(String((e as { stderr?: unknown }).stderr))) return null;
    throw e;
  }
  return found.state === "OPEN"
    ? { number: found.number, url: found.url, isDraft: !!found.isDraft }
    : null;
}

// Runs detached from the status line: az/gh take ~1s and Claude Code cancels a status line that is still running.
function refreshPr(host: string, branch: string, remote: string, cacheFile: string): void {
  let pr: Pr | null = null;
  let error: string | null = null;
  try {
    pr = host === "azdo" ? fetchAzdoPr(branch, remote) : fetchGithubPr(branch);
  } catch (e) {
    const err = e as { stderr?: unknown; message?: unknown };
    error = String(err.stderr || err.message || e).slice(0, 300);
  }
  writeJsonAtomic(cacheFile, { checkedAt: Date.now(), pr, error });
}

function getBranchPr(branch: string, gitDir: string): Pr | null {
  if (branch === "HEAD") return null;
  const remote = git(["remote", "get-url", "origin"]);
  const host = prHost(remote);
  if (!host || !remote) return null;

  const cacheDir = `${gitDir}/statusbar`;
  const cacheFile = `${cacheDir}/pr-${branch.replace(/[^\w.-]/g, "_")}.json`;
  const cache = readJson(cacheFile);
  const now = Date.now();
  const stale = !cache?.checkedAt || now - cache.checkedAt > PR_TTL_MS;
  const refreshing =
    cache?.startedAt &&
    now - cache.startedAt < PR_REFRESH_TIMEOUT_MS &&
    (!cache.checkedAt || cache.startedAt > cache.checkedAt);

  if (stale && !refreshing) {
    try {
      mkdirSync(cacheDir, { recursive: true });
      writeJsonAtomic(cacheFile, { ...cache, startedAt: now });
      spawn(
        process.execPath,
        [process.argv[1] ?? "", "--refresh-pr", host, branch, remote, cacheFile],
        {
          detached: true,
          stdio: "ignore",
        },
      ).unref();
    } catch {}
  }

  return cache?.pr || null;
}

function formatPr(pr: Pr): string {
  const label = pr.isDraft ? `PR #${pr.number} draft` : `PR #${pr.number}`;
  return colorize(`\x1b]8;;${pr.url}\x07${label}\x1b]8;;\x07`, "\x1b[4;38;5;248m");
}

function getCavemanBadge(): string | null {
  const flag = `${homedir()}/.claude/.caveman-active`;
  try {
    const mode = readFileSync(flag, "utf8").trim();
    if (!mode) return null;
    const label = mode === "full" ? "caveman" : `caveman:${mode}`;
    return colorize(`[${label}]`, "\x1b[90m");
  } catch {
    return null;
  }
}

function generateStatusLine(inputData: StatusInput): string {
  const where: string[] = [];
  const { workspace = {} } = inputData;

  if (workspace.current_dir) {
    where.push(colorize(`/ ${basename(workspace.current_dir)}`, "\x1b[1;38;5;248m"));
  }

  const gitInfo = getGitInfo();
  if (gitInfo) where.push(colorize(`⌥ ${gitInfo.branch}`, "\x1b[38;5;242m"));

  // Dr.Max enterprise login (see _claude_config_dir in functions)
  if (process.env.CLAUDE_CONFIG_DIR?.endsWith(".claude-drmax")) {
    where.push(colorize("Dr.Max", "\x1b[38;5;71m"));
  }

  const pr = gitInfo && getBranchPr(gitInfo.branch, gitInfo.gitDir);
  if (pr) where.push(formatPr(pr));

  // Model/effort/style live in the footer (mods/quiet-footer)
  const cavemanBadge = getCavemanBadge();
  if (cavemanBadge) where.push(cavemanBadge);

  const sep = colorize(" | ", "\x1b[90m");
  return where.join(sep);
}

function main(): void {
  if (process.stdin.isTTY) {
    console.log(colorize("❯ [Claude] No Input", "\x1b[31m"));
    return;
  }

  try {
    const inputData = JSON.parse(readFileSync(0, "utf8")) as StatusInput;
    console.log(generateStatusLine(inputData));
  } catch {
    console.log(colorize("❯ [Claude] Unknown", "\x1b[31m"));
  }
}

if (process.argv[2] === "--refresh-pr") {
  const [host = "", branch = "", remote = "", cacheFile = ""] = process.argv.slice(3, 7);
  refreshPr(host, branch, remote, cacheFile);
} else {
  main();
}
