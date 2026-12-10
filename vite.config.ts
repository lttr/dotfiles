export default {
  // Format code only; prose, HTML and config files keep their own style.
  fmt: {
    ignorePatterns: [
      "bootstrap",
      "claude/_archived",
      "**/*.{md,html,json,jsonc,toml,yaml,yml,css}",
    ],
  },
  lint: {
    // bootstrap/ is still Deno; _archived/ is kept for reference only.
    ignorePatterns: ["bootstrap", "claude/_archived"],
    options: { typeAware: true, typeCheck: true },
  },
};
