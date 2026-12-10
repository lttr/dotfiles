#!/usr/bin/env node
import { QUICK, readStdin, streamToGlow } from "../lib/anthropic.ts";

const piped = await readStdin();
const question = [process.argv.slice(2).join(" "), piped].filter(Boolean).join("\n\n");
if (!question) {
  console.error("usage: aiq <question>  (or pipe text in: cat file | aiq <question>)");
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const system = `You answer quick questions from a developer in their terminal. The answer is rendered as markdown, so use formatting where it helps (lists, code blocks), but keep it light.

Lead with the answer, then add only the detail that helps. Keep it as short as the question allows. Answer in the language of the question.

Search the web when the answer depends on recent events, current versions or prices, or facts you are unsure about. Today is ${today}.`;

process.exit(
  await streamToGlow({
    ...QUICK,
    max_tokens: 16000,
    system,
    tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }],
    messages: [{ role: "user", content: question }],
  }),
);
