import { expect, test } from "claude-code/testing";

const hint = (text: string) =>
  ({
    plugin: "quiet-footer",
    component: "PromptHint",
    props: { isDraft: false, isWorking: false, hint: text },
  }) as const;

const usage = (tokens?: number) => ({
  value: {
    startedAt: 0,
    context: { tokens, window: 1_000_000, percent: tokens && tokens / 10_000 },
    rateLimits: [],
    cost: { usd: 0 },
  },
});

const session = (on: any) => {
  on("session.model", () => ({ value: "claude-opus-5-5" }));
  on("settings.read", () => ({
    value: {
      effortLevel: "low",
      modelSettings: { "claude-opus-5-5": { effortLevel: "medium" } },
      outputStyle: "Concise",
    },
  }));
};

test("the footer shows the context size and model line in place of the mode and interrupt hints", async ($, on) => {
  on("session.usage", () => usage(132_400));
  session(on);

  for (const surface of ["terminal", "desktop"] as const) {
    for (const [given, shown] of [
      ["(shift+tab to cycle) · esc to interrupt", "132k · opus-5.5|medium|concise"],
      [
        "(shift+tab to cycle) · ? for shortcuts",
        "132k · opus-5.5|medium|concise · ? for shortcuts",
      ],
    ] as const) {
      const ui = await $.ui.mount({ ...hint(given), surface });
      expect((await ui.find({ type: "Text", text: /132k/ }))?.text).toBe(shown);
      await ui.unmount();
    }
  }
});

test("before the first response only the model line shows", async ($, on) => {
  on("session.usage", () => usage(undefined));
  session(on);

  const ui = await $.ui.mount({
    ...hint("(shift+tab to cycle) · esc to interrupt"),
    surface: "terminal",
  });
  expect((await ui.find({ type: "Text", text: /opus/ }))?.text).toBe("opus-5.5|medium|concise");
  await ui.unmount();
});
