import { BIN_DIR, DOTFILES, HOME, SCRIPTS } from "../constants.ts";
import { Config, fs, path } from "../deps.ts";
import { binDirectory } from "./directories.ts";

async function getExecutableScriptsConfig(dir: string): Promise<Config[]> {
  const config: Config[] = [];
  for await (
    const entry of fs.walk(dir, {
      exts: ["sh", "ts", "js"],
      includeDirs: false,
      // Shared helpers, not commands: lib/sh.ts would shadow /bin/sh.
      skip: [/\/scripts\/lib\//],
    })
  ) {
    const scriptNameWithoutExtension = path.parse(entry.path).name;
    const dest = path.join(BIN_DIR, scriptNameWithoutExtension);
    config.push({
      symlink: {
        dest,
        src: entry.path,
        dependsOn: binDirectory,
      },
    });
  }
  return config;
}

const executableScripts: Config[] = await getExecutableScriptsConfig(SCRIPTS);

// Default profile of the installed Firefox (the [Install...] section's Default=),
// or undefined when Firefox has not created a profile yet.
function firefoxDefaultProfile(): string | undefined {
  const root = path.join(HOME, ".mozilla/firefox");
  let ini: string;
  try {
    ini = Deno.readTextFileSync(path.join(root, "profiles.ini"));
  } catch {
    return undefined;
  }
  const install = ini.split(/^(?=\[)/m).find((s) => s.startsWith("[Install"));
  const profile = install?.match(/^Default=(.+)$/m)?.[1].trim();
  return profile ? path.join(root, profile) : undefined;
}

const firefoxProfile = firefoxDefaultProfile();
const firefoxConfig: Config[] = firefoxProfile
  ? [
    {
      symlink: {
        dest: path.join(firefoxProfile, "user.js"),
        src: path.join(DOTFILES, "firefox/user.js"),
      },
    },
    {
      symlink: {
        dest: path.join(firefoxProfile, "chrome/userContent.css"),
        src: path.join(DOTFILES, "firefox/userContent.css"),
      },
    },
  ]
  : [];

export const symlinks: Config[] = [
  {
    symlink: {
      dest: path.join(HOME, ".config/kitty/kitty.conf"),
      src: path.join(DOTFILES, "kitty.conf"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/ranger/commands.py"),
      src: path.join(DOTFILES, "ranger/commands.py"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/ranger/rc.conf"),
      src: path.join(DOTFILES, "ranger/rc.conf"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/ranger/rifle.conf"),
      src: path.join(DOTFILES, "ranger/rifle.conf"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/ranger/scope.sh"),
      src: path.join(DOTFILES, "ranger/scope.sh"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/atuin/config.toml"),
      src: path.join(DOTFILES, "atuin/config.toml"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".gitconfig"),
      src: path.join(DOTFILES, "gitconfig"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/git/ignore"),
      src: path.join(DOTFILES, "gitignore"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/nvim/init.lua"),
      src: path.join(DOTFILES, "nvim/init.lua"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/nvim/lua"),
      src: path.join(DOTFILES, "nvim/lua"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/nvim/after"),
      src: path.join(DOTFILES, "nvim/after"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/nvim/snippets"),
      src: path.join(DOTFILES, "nvim/snippets"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".config/nvim/plugin/plugins"),
      src: path.join(DOTFILES, "nvim/plugin"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".zshenv"),
      src: path.join(DOTFILES, "zshenv"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".zshrc"),
      src: path.join(DOTFILES, "zshrc"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, ".zsh_plugins.txt"),
      src: path.join(DOTFILES, "zsh_plugins.txt"),
    },
  },
  {
    symlink: {
      dest: path.join(HOME, "bin/fd"),
      src: "/usr/bin/fdfind",
    },
  },
  // ~/.claude is the private account, ~/.claude-drmax the Dr.Max enterprise one
  // (selected by _claude_config_dir in functions); both share the same config
  ...[".claude", ".claude-drmax"].flatMap((configDir) =>
    [
      "settings.json",
      "CLAUDE.md",
      "output-styles",
      "agents",
      "skills",
      "hooks",
      "themes",
    ]
      .map((name) => ({
        symlink: {
          dest: path.join(HOME, configDir, name),
          src: path.join(DOTFILES, "claude", name),
        },
      }))
  ),
  // One plugin install (marketplaces, cache) for both accounts
  {
    symlink: {
      dest: path.join(HOME, ".claude-drmax/plugins"),
      src: path.join(HOME, ".claude/plugins"),
    },
  },
  ...firefoxConfig,
  ...executableScripts,
];
