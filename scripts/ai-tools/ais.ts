#!/usr/bin/env node
import { argsOrUsage, QUICK, streamText } from "../lib/anthropic.ts";

const input = argsOrUsage("ais <query>");

const system = `You are a web search expert. Search the web for the given query and return the 3 most relevant results. Format your response as a description on one line (max 80 characters) followed by the URL. Use this exact format:

<example_output>
Short description here
URL

Short description here
URL

Short description here
URL
</example_output>

Your reply is printed raw to a terminal, so output only the 3 results in this format, with no markdown, intro or commentary.`;

console.log("");
await streamText(
  {
    ...QUICK,
    max_tokens: 8192,
    system,
    tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }],
    messages: [{ role: "user", content: `Search query: ${input}` }],
  },
  process.stdout,
);

console.log();
