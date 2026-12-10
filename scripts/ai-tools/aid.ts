#!/usr/bin/env node
import { argsOrUsage, QUICK, streamToGlow } from "../lib/anthropic.ts";

const input = argsOrUsage("aid <text>");

const system = `Explain the word like a dictionary, no more than 3 sentences or bullet points. Use the same language as the input is, english is the default.`;

process.exit(
  await streamToGlow({
    ...QUICK,
    max_tokens: 4096,
    system,
    messages: [{ role: "user", content: `<input>${input}</input>` }],
  }),
);
