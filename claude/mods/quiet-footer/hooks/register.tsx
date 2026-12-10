import type { EngineInterface, Register } from "claude-code";

const SEPARATOR = " · ";
// ansi256(242), the status line's branch gray; the theme's dim color is too bright
const MODEL_COLOR = "#6c6c6c";
const HIDDEN = /shift\+tab to cycle|esc to interrupt/;

function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
  return `${tokens}`;
}

function contextColor(tokens: number): string | undefined {
  if (tokens >= 500_000) return "#ff0000";
  if (tokens >= 200_000) return "#ff8700";
  if (tokens >= 120_000) return "#ffd700";
  return undefined;
}

// "claude-opus-5-5" -> "opus-5.5"; "Opus 5.5 (1M context)" -> "opus-5.5"
function shortModel(model: string): string {
  const [, family, major, minor] = model.match(/^claude-([a-z]+)-(\d+)-(\d+)/) ?? [];
  if (family) return `${family}-${major}.${minor}`;
  return model
    .replace(/\s*\([^)]*context\)/, "")
    .toLowerCase()
    .replace(/\s+/g, "-");
}

// "opus-5.5|medium|concise"
async function modelLine($: EngineInterface): Promise<string> {
  const [model, globalEffort, modelSettings, style] = await Promise.all([
    $.session.model(),
    $.settings.read({ key: "effortLevel" }),
    $.settings.read({ key: "modelSettings" }),
    $.settings.read({ key: "outputStyle" }),
  ]);
  // Per-model effort (modelSettings["claude-opus-5-5"].effortLevel) wins over the global one
  const perModel = (modelSettings as Record<string, { effortLevel?: unknown }> | undefined)?.[
    model.replace(/\[.*\]$/, "")
  ]?.effortLevel;
  const effort = perModel ?? globalEffort;
  return [
    shortModel(model),
    typeof effort === "string" ? effort : undefined,
    typeof style === "string" && style.toLowerCase() !== "default"
      ? style.toLowerCase()
      : undefined,
  ]
    .filter(Boolean)
    .join("|");
}

export const register: Register = (on) => {
  on("ui.render", { component: "PromptHint" }, async ($, e, _next) => {
    const kept = e.props.hint.split(SEPARATOR).filter((part) => part && !HIDDEN.test(part));
    const [{ tokens }, model] = await Promise.all([
      $.session.usage().then((u) => u.context),
      modelLine($),
    ]);
    const { Text } = $.ui.resolve(e);
    const color = tokens === undefined ? undefined : contextColor(tokens);
    return (
      <Text>
        {tokens !== undefined && (
          <Text color={color} dimColor={!color}>
            {formatTokens(tokens) + SEPARATOR}
          </Text>
        )}
        <Text color={MODEL_COLOR}>{model}</Text>
        <Text dimColor>{kept.map((part) => SEPARATOR + part).join("")}</Text>
      </Text>
    );
  });
};
