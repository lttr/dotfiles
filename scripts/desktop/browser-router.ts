#!/usr/bin/env node
/**
 * Browser router: picks a browser per URL instead of always using the default.
 *
 * Usage:
 *   browser-router <url>...        open URLs in the matching browser
 *   browser-router --test <url>... print which browser would be used
 *   browser-router --install       register as the system http/https handler
 *   browser-router --uninstall     restore the previous handlers
 *   browser-router --status        show the current handler per mime type
 *   browser-router --log           follow the log (~/.local/state/browser-router/router.log)
 */

import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { dirname } from "node:path";
import { exec, run } from "../lib/sh.ts";

type Browser = {
  name: string;
  /** Wayland app_id, used to raise the window after handing over the URLs. */
  appId: string;
  open: (urls: string[]) => Promise<void>;
};

const HOME = homedir();

/**
 * GUI apps (e.g. Claude Desktop) launch us with a minimal PATH that lacks the
 * user bin dirs, so helpers like cosmic-raise and edgeopen would not be
 * found. Prepend them.
 */
const USER_PATHS = [
  `${HOME}/bin`,
  `${HOME}/.local/bin`,
  `${HOME}/.cargo/bin`,
  `${HOME}/.vite-plus/bin`,
  // edgeopen runs edge-open.ts from ~/code/done, which is still a Deno script.
  `${HOME}/.deno/bin`,
  "/home/linuxbrew/.linuxbrew/bin",
];
process.env.PATH = [
  ...USER_PATHS,
  ...(process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(":"),
]
  .filter((p, i, all) => p && all.indexOf(p) === i)
  .join(":");

const STATE_DIR = `${HOME}/.local/state/browser-router`;
const LOG_PATH = `${STATE_DIR}/router.log`;
const LOG_MAX_BYTES = 1_000_000;
const T0 = performance.now();

/** Append a timestamped line to the log. Never throws: logging must not block opening a URL. */
function log(msg: string) {
  try {
    const ms = Math.round(performance.now() - T0);
    mkdirSync(STATE_DIR, { recursive: true });
    appendFileSync(LOG_PATH, `${new Date().toISOString()} [${process.pid}] +${ms}ms ${msg}\n`);
  } catch {
    // ignore
  }
}

/** Keep one previous log around once the current one grows past LOG_MAX_BYTES. */
function rotateLog() {
  try {
    if (statSync(LOG_PATH).size > LOG_MAX_BYTES) renameSync(LOG_PATH, `${LOG_PATH}.1`);
  } catch {
    // no log yet
  }
}

/** Command line of a process, for logging who called us. */
function cmdline(pid: number): string {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ").trim().slice(0, 200);
  } catch {
    return "?";
  }
}

/** Run cosmic-raise and return its exit code (-1 if it could not run). */
async function cosmicRaise(...args: string[]): Promise<number> {
  try {
    const { code } = await run("cosmic-raise", args, { stderr: "pipe" });
    return code;
  } catch {
    return -1;
  }
}

/** Is `appId` the focused window? cosmic-raise exits 0 if so, 1 if not, 10 if it has no window. */
async function isFocused(appId: string): Promise<boolean> {
  const code = await cosmicRaise("--is-focused", appId);
  // Anything else means no usable helper: nothing to wait for.
  return code !== 1 && code !== 10;
}

/**
 * Raise the browser window. Handing a URL to an already-running browser does
 * not raise it under Wayland/COSMIC — the compositor decides focus, and this
 * process is not the focused app. cosmic-raise asks the compositor
 * directly. Called only after the hand-off process has exited (it would steal
 * focus back on exit), and stops the moment the window holds focus: if the
 * user switches away after that, leave them alone. Retries only cover a cold
 * start, where the window may not exist yet.
 */
async function raise(appId: string) {
  for (let i = 0; i < 8; i++) {
    if (await isFocused(appId)) {
      log(`raise ${appId}: focused after ${i} activate attempt(s)`);
      return;
    }
    await cosmicRaise(appId);
    await sleep(300);
  }
  log(`raise ${appId}: gave up, window never got focus`);
}

/** Wait for the hand-off process to exit, capped at `capMs`, and log how it ended. */
async function waitHandoff(name: string, child: ChildProcess, capMs: number) {
  // A missing binary surfaces as an "error" event; reject so open() logs it.
  const status = new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code, signal) => resolve({ code, signal }));
  });
  log(`${name}: hand-off spawned (pid ${child.pid})`);
  const result = await Promise.race([
    status.then((s) => `exited code=${s.code}${s.signal ? ` signal=${s.signal}` : ""}`),
    sleep(capMs).then(() => `still running after ${capMs}ms cap (cold start?)`),
  ]);
  log(`${name}: hand-off ${result}`);
}

const FIREFOX: Browser = {
  name: "Firefox",
  appId: "firefox",
  open: async (urls) => {
    // With Firefox running, this process hands the URLs over and exits; wait
    // for that (capped — on a cold start it is the browser itself).
    const handoff = spawn("/usr/lib/firefox/firefox-bin", urls, { stdio: "ignore" });
    handoff.unref();
    await waitHandoff("Firefox", handoff, 3000);
  },
};

/**
 * Edge must come up through `edgeopen`: it owns the dedicated automation
 * profile and the CDP debug port that the az-login and day-start skills
 * attach to. Launching Edge any other way would create a second,
 * non-debuggable instance on a different profile.
 */
const EDGE_OPEN = `${HOME}/bin/edgeopen`;
const EDGE_PROFILE = `${HOME}/.var/app/com.microsoft.Edge/config/microsoft-edge-az`;

const EDGE: Browser = {
  name: "Microsoft Edge",
  appId: "microsoft-edge",
  open: async (urls) => {
    // Starts Edge on the automation profile, or returns straight away when a
    // debuggable instance is already up.
    log(`Edge: running ${EDGE_OPEN}`);
    const opened = await run(EDGE_OPEN, [], { stderr: "pipe" }).catch((e: unknown) => e as Error);
    log(
      `Edge: edgeopen ${opened instanceof Error ? `failed: ${opened.message}` : `exited code=${opened.code}`}`,
    );
    // Same --user-data-dir, so Edge's singleton lock hands the URLs to that
    // instance instead of starting another one. This process exits once the
    // hand-off is done; wait for it (capped, in case it ends up being the
    // browser itself) so the window is raised after the tab actually opens.
    const handoff = spawn(
      "/usr/bin/flatpak",
      [
        "run",
        "--branch=stable",
        "--arch=x86_64",
        "--command=/app/bin/edge",
        "com.microsoft.Edge",
        `--user-data-dir=${EDGE_PROFILE}`,
        ...urls,
      ],
      { stdio: "ignore" },
    );
    handoff.unref();
    await waitHandoff("Edge", handoff, 5000);
  },
};

/**
 * Hosts routed to Edge. Matches the host itself and any subdomain of it,
 * so "sharepoint.com" also covers "drmax.sharepoint.com".
 */
const EDGE_HOSTS = [
  "dev.azure.com",
  "visualstudio.com",
  "sharepoint.com",
  "teams.microsoft.com",
  "cloud.microsoft", // outlook.cloud.microsoft, bookings.cloud.microsoft, ...
  "login.microsoftonline.com", // Entra ID sign-in, e.g. SSO links from CLIs
  "mydrmax.atlassian.net",
  "atlassian.com",
  "lucid.app",
  "drmax-gl.space",
  "drmax-cz.live",
];

/**
 * Extra host patterns for Edge, tested against the hostname. vpn*.dr-max.global
 * is the Cisco VPN SAML sign-in: in Edge, az-login's vpn-signin.ts fills it in
 * from 1Password.
 */
const EDGE_HOST_PATTERNS = [
  /drmax-gl/,
  /drmax-[a-z]{2}\.space$/,
  /^vpn(-[a-z0-9]+)?\.dr-max\.global$/,
];

const EDGE_HOST_RE = new RegExp(
  `^(.+\\.)?(${EDGE_HOSTS.map((h) => h.replace(/\./g, "\\.")).join("|")})$`,
);

/** First matching rule wins. */
const RULES: Array<{ match: (url: URL) => boolean; browser: Browser }> = [
  {
    match: (u) =>
      EDGE_HOST_RE.test(u.hostname) || EDGE_HOST_PATTERNS.some((re) => re.test(u.hostname)),
    browser: EDGE,
  },
];

const DEFAULT_BROWSER = FIREFOX;

const DESKTOP_ID = "browser-router.desktop";
const APPS_DIR = `${HOME}/.local/share/applications`;
const DESKTOP_PATH = `${APPS_DIR}/${DESKTOP_ID}`;
const BACKUP_PATH = `${HOME}/.local/state/browser-router/previous-defaults.json`;
const MIME_TYPES = [
  "x-scheme-handler/http",
  "x-scheme-handler/https",
  "text/html",
  "application/xhtml+xml",
];

function pick(url: string): Browser {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return DEFAULT_BROWSER;
  }
  return RULES.find((r) => r.match(parsed))?.browser ?? DEFAULT_BROWSER;
}

async function open(urls: string[]) {
  const byBrowser = new Map<Browser, string[]>();
  for (const url of urls) {
    const b = pick(url);
    byBrowser.set(b, [...(byBrowser.get(b) ?? []), url]);
  }
  await Promise.all(
    [...byBrowser].map(async ([browser, group]) => {
      log(`${browser.name} <- ${group.join(" ")}`);
      try {
        await browser.open(group);
        await raise(browser.appId);
      } catch (e) {
        log(`${browser.name}: ERROR ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      }
    }),
  );
}

/**
 * mimeapps.list files that matter, most specific first. Desktop-specific lists
 * (e.g. cosmic-mimeapps.list under COSMIC) win over the generic one, and
 * `xdg-mime` only ever writes the generic one — so patch them all.
 */
function mimeappsFiles(): string[] {
  const desktops = (process.env.XDG_CURRENT_DESKTOP ?? "")
    .split(":")
    .filter(Boolean)
    .map((d) => d.toLowerCase());
  const paths = [
    ...desktops.map((d) => `${HOME}/.config/${d}-mimeapps.list`),
    `${HOME}/.config/mimeapps.list`,
  ];
  return paths.filter((p) => statSync(p, { throwIfNoEntry: false })?.isFile() ?? false);
}

/** Set `[Default Applications]` entries in one mimeapps.list; returns the replaced values. */
function setDefaults(path: string, entries: Record<string, string>): Record<string, string> {
  const lines = readFileSync(path, "utf8").split("\n");
  const previous: Record<string, string> = {};
  const pending = new Set(Object.keys(entries));

  let groupStart = lines.findIndex((l) => l.trim() === "[Default Applications]");
  if (groupStart === -1) {
    lines.unshift("[Default Applications]", "");
    groupStart = 0;
  }
  let groupEnd = groupStart + 1;
  while (groupEnd < lines.length && !lines[groupEnd].trim().startsWith("[")) groupEnd++;

  for (let i = groupStart + 1; i < groupEnd; i++) {
    const key = lines[i].split("=")[0].trim();
    if (key in entries) {
      previous[key] = lines[i].slice(lines[i].indexOf("=") + 1).trim();
      lines[i] = `${key}=${entries[key]}`;
      pending.delete(key);
    }
  }
  const added = [...pending].map((k) => `${k}=${entries[k]}`);
  lines.splice(groupEnd, 0, ...added);

  writeFileSync(path, lines.join("\n"));
  return previous;
}

/**
 * A node path that survives upgrades: the vite-plus shim. process.execPath
 * resolves to a versioned dir (~/.vite-plus/js_runtime/node/<version>/bin/node)
 * that disappears once that Node version is pruned.
 */
function nodePath(): string {
  const shim = `${HOME}/.vite-plus/bin/node`;
  return existsSync(shim) ? shim : process.execPath;
}

/**
 * The desktop entry calls node by absolute path: the script's
 * `#!/usr/bin/env node` shebang fails under the minimal PATH GUI apps pass on.
 */
async function install() {
  writeFileSync(
    DESKTOP_PATH,
    `[Desktop Entry]
Type=Application
Name=Browser Router
GenericName=Web Browser
Comment=Opens URLs in a browser chosen by URL pattern
Exec=${nodePath()} ${HOME}/bin/browser-router %u
Terminal=false
NoDisplay=true
MimeType=${MIME_TYPES.join(";")};
Categories=Network;WebBrowser;
`,
  );

  const entries = Object.fromEntries(MIME_TYPES.map((m) => [m, DESKTOP_ID]));
  const backup: Record<string, Record<string, string>> = {};
  for (const path of mimeappsFiles()) {
    backup[path] = setDefaults(path, entries);
    console.log(`Patched ${path}`);
  }
  // Re-installing must not overwrite the real previous defaults with our own entries.
  if (!statSync(BACKUP_PATH, { throwIfNoEntry: false })?.isFile()) {
    mkdirSync(dirname(BACKUP_PATH), { recursive: true });
    writeFileSync(BACKUP_PATH, JSON.stringify(backup, null, 2));
  }

  await run("update-desktop-database", [APPS_DIR]);
  console.log(`Installed ${DESKTOP_PATH}; previous defaults saved to ${BACKUP_PATH}`);
}

function uninstall() {
  let backup: Record<string, Record<string, string>> = {};
  try {
    backup = JSON.parse(readFileSync(BACKUP_PATH, "utf8"));
  } catch {
    console.warn(`No backup at ${BACKUP_PATH}; falling back to firefox.desktop`);
    backup = Object.fromEntries(
      mimeappsFiles().map((p) => [
        p,
        Object.fromEntries(MIME_TYPES.map((m) => [m, "firefox.desktop"])),
      ]),
    );
  }
  for (const [path, entries] of Object.entries(backup)) {
    if (Object.keys(entries).length === 0) continue;
    setDefaults(path, entries);
    console.log(`Restored ${path}`);
  }
}

async function status() {
  for (const m of MIME_TYPES) {
    const out = await run("xdg-mime", ["query", "default", m]);
    console.log(`${m} -> ${out.stdout.trim()}`);
  }
  for (const path of mimeappsFiles()) {
    const hit = readFileSync(path, "utf8")
      .split("\n")
      .filter((l) => MIME_TYPES.some((m) => l.startsWith(`${m}=`)));
    console.log(`\n${path}\n  ${hit.join("\n  ")}`);
  }
}

const args = process.argv.slice(2);
switch (args[0]) {
  case undefined:
    console.error("usage: browser-router [--install|--uninstall|--status|--test] <url>...");
    process.exit(1);
  case "--install":
    await install();
    break;
  case "--uninstall":
    uninstall();
    break;
  case "--status":
    await status();
    break;
  case "--log":
    await exec("tail", ["-n", "50", "-F", LOG_PATH]);
    break;
  case "--test":
    for (const url of args.slice(1)) console.log(`${url} -> ${pick(url).name}`);
    break;
  default:
    rotateLog();
    log(`start args=${JSON.stringify(args)} parent=${process.ppid} (${cmdline(process.ppid)})`);
    await open(args);
    log("done");
}
