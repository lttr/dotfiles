// Helpers around node:child_process for running commands from scripts.
// Commands take an argument list, never a shell string, so nothing needs quoting.
import { spawn } from "node:child_process";
import type { Writable } from "node:stream";

export interface RunOptions {
  /** Text written to the command's stdin. */
  input?: string;
  /** Working directory. */
  cwd?: string;
  /** Ignore stdin (default) or let the command read the terminal. Ignored when `input` is set. */
  stdin?: "ignore" | "inherit";
  /** Let stderr through to the terminal (default), capture it, or discard it. */
  stderr?: "inherit" | "pipe" | "ignore";
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run a command and capture stdout. Never throws on a non-zero exit. */
export function run(cmd: string, args: string[] = [], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      stdio: [
        opts.input === undefined ? (opts.stdin ?? "ignore") : "pipe",
        "pipe",
        opts.stderr ?? "inherit",
      ],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr?.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    if (opts.input !== undefined) child.stdin?.end(opts.input);
  });
}

/** Run a command and return its trimmed stdout. Throws on a non-zero exit. */
export async function text(
  cmd: string,
  args: string[] = [],
  opts: RunOptions = {},
): Promise<string> {
  const r = await run(cmd, args, opts);
  if (r.code !== 0)
    throw new Error(
      `${cmd} ${args.join(" ")} exited with ${r.code}${r.stderr ? `: ${r.stderr.trim()}` : ""}`,
    );
  return r.stdout.trimEnd();
}

/** Run a command with the terminal attached. Resolves with the exit code. */
export function exec(
  cmd: string,
  args: string[] = [],
  opts: { cwd?: string; stderr?: "inherit" | "ignore" } = {},
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      stdio: ["inherit", "inherit", opts.stderr ?? "inherit"],
    });
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
}

/** Start a command that reads from a stream you write to, e.g. a pager like glow. */
export function pipeTo(
  cmd: string,
  args: string[] = [],
): { stdin: Writable; done: Promise<number> } {
  const child = spawn(cmd, args, { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  return { stdin: child.stdin, done };
}

/** True when the command is found on PATH. */
export async function has(cmd: string): Promise<boolean> {
  return (
    (await run("sh", ["-c", 'command -v "$1" >/dev/null', "sh", cmd]).catch(() => ({ code: 1 })))
      .code === 0
  );
}
