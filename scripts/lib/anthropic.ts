// Shared Anthropic client setup and output helpers for the ai-tools scripts.
import type Anthropic from "@anthropic-ai/sdk";
import { pipeTo } from "./sh.ts";

// Loaded at run time so a machine without node_modules gets a hint, not a stack trace.
const Sdk = await import("@anthropic-ai/sdk").then(
  (m) => m.default,
  (error: NodeJS.ErrnoException) => {
    if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    console.error("@anthropic-ai/sdk is not installed. Run `vp install` in ~/dotfiles.");
    process.exit(1);
  },
);

/** Model and effort for quick one-shot terminal helpers. */
export const QUICK = { model: "claude-haiku-5-5", output_config: { effort: "low" } } as const;

/** The command-line arguments joined into one string; prints usage and exits when there are none. */
export function argsOrUsage(usage: string): string {
  const input = process.argv.slice(2).join(" ");
  if (!input) {
    console.error(`usage: ${usage}`);
    process.exit(1);
  }
  return input;
}

export function client(): Anthropic {
  return new Sdk({ apiKey: process.env.ANTHROPIC_API_KEY_FOR_TOOLS });
}

/** Join the text blocks of a response. */
export function textOf(message: Anthropic.Message): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

/** Note to append when the model stopped early, or an empty string. */
export function stopNote(stopReason: string | null): string {
  return stopReason === "refusal" || stopReason === "max_tokens" ? `(stopped: ${stopReason})` : "";
}

/** Stream a response's text into a writable, e.g. stdout or a pager. Returns the final message. */
export async function streamText(
  params: Anthropic.MessageStreamParams,
  out: NodeJS.WritableStream,
): Promise<Anthropic.Message> {
  const stream = client().messages.stream(params);
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta")
      out.write(event.delta.text);
  }
  return stream.finalMessage();
}

/** Stream a response as markdown through glow. Resolves with glow's exit code. */
export async function streamToGlow(params: Anthropic.MessageStreamParams): Promise<number> {
  const glow = pipeTo("glow");
  try {
    const message = await streamText(params, glow.stdin);
    const note = stopNote(message.stop_reason);
    if (note) glow.stdin.write(`\n\n*${note}*\n`);
  } catch (error) {
    glow.stdin.write(`\n\n**Error:** ${error instanceof Error ? error.message : String(error)}\n`);
  } finally {
    glow.stdin.end();
  }
  return glow.done;
}

/** Read piped stdin, or an empty string when stdin is a terminal. */
export async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data.trim();
}
