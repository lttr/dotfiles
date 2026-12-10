#!/usr/bin/env node
import { styleText } from "node:util";
import { run } from "../lib/sh.ts";
import { argsOrUsage, client, QUICK, textOf } from "../lib/anthropic.ts";

const input = argsOrUsage("aix <task>");

const system = `You are a command line expert. Given a task, respond with a oneliner, that can
be executed in Bash shell and would satisfy task instructions. I value readable
output, long variant of arguments. Prefer fd (fd-find) over find for file searching and rg (ripgrep) over grep for text searching.

A script reads your reply: it prints the first line and pastes the second line
into the user's shell, so reply with exactly two plain-text lines and nothing
else (no code fences, notes or blank lines). The first line explains the
command, with each part in brackets followed by what it does, as in the example.
The second line is the command.
<example>
List directory contents [ls -l] a long listing format [ls -t] sort by modification time, newest first
ls -lt
</example>`;

const response = await client().messages.create({
  ...QUICK,
  max_tokens: 4096,
  system,
  messages: [{ role: "user", content: `Task: ${input}` }],
});

const reply = textOf(response);

const lines = reply.split("\n").filter((l) => l.trim());

// The explanation goes to stderr and the command to stdout, so the `aix` zsh function
// (see ~/dotfiles/functions) can put the command into the prompt with `print -z`.
if (lines.length < 2) {
  console.error(reply);
  process.exit(1);
}
const [explanation, command] = lines;
console.error(`\n${styleText("dim", explanation)}`);
console.log(command);
if (process.stdout.isTTY) {
  await run("wl-copy", [], { input: command });
  console.error(styleText("dim", "(copied to clipboard)"));
}
