import { refuseUndeclaredArgs, type CommandArgs } from './command-args.ts';

type Handler = (args: string[]) => Promise<void>;
export interface Command {
  description: string;
  usage?: string;
  /** What `usage` abbreviates, printed under the description as `[option, what it does]` */
  options?: ReadonlyArray<readonly [string, string]>;
  /** What the command takes, anything else being refused before it loads. A command without it refuses its own leftovers */
  takes?: CommandArgs;
  load?: () => Promise<Handler>;
  detailedHelp?: boolean;
  children?: Record<string, Command>;
}

/** Routing and help share the same explicit app/pack command tree. */
export const COMMANDS = {
  install: {
    usage: '[version] [--replace] [--channel production|beta] [--relaunch]',
    description: 'Install the app; production by default',
    load: async () => (await import('./commands/install.ts')).install,
    detailedHelp: true,
  },
  upgrade: {
    usage: '[version] [--channel production|beta] [--force] [--relaunch]',
    description: 'Upgrade an installed app',
    load: async () => (await import('./commands/upgrade.ts')).upgrade,
    detailedHelp: true,
  },
  uninstall: {
    usage: '[--channel production|beta]',
    description: 'Uninstall the app; keep user data',
    load: async () => (await import('./commands/uninstall.ts')).uninstall,
    detailedHelp: true,
  },
  open: {
    usage: '[--channel production|beta|preview]',
    description: 'Open the installed app',
    load: async () => (await import('./commands/open.ts')).open,
    detailedHelp: true,
  },
  doctor: {
    usage: '[--channel production|beta|preview] [--json | --logs [--follow] [--lines <count>]]',
    description: 'Check the installed app and where its data is, or read its log',
    load: async () => (await import('./commands/doctor.ts')).doctor,
    detailedHelp: true,
  },
  db: {
    usage: '<command> [options]',
    description: 'Query, export, import, or reset app data',
    load: async () => (await import('./commands/db/index.ts')).db,
    detailedHelp: true,
  },
  profiles: {
    usage: '[command] [options]',
    description: 'Manage app data directories and profiles',
    load: async () => (await import('./commands/profiles.ts')).profiles,
    detailedHelp: true,
  },
  pack: {
    description: 'Author, build, test, and manage packs',
    children: {
      init: {
        usage: '[name]',
        takes: { words: 1 },
        description: 'Scaffold a new pack, or add the tests a pack lacks',
        load: async () => (await import('./commands/init.ts')).init,
        detailedHelp: true,
      },
      add: {
        usage: '<entity> [options]',
        description: 'Add a feature, step, action, or other pack entity',
        load: async () => (await import('./commands/add.ts')).add,
        detailedHelp: true,
      },
      build: {
        usage: '[--dev [--frontend] | --release | --codegen | --watch] [--force]',
        description: 'Build the pack into dist/',
        takes: { flags: ['--dev', '--frontend', '--release', '--codegen', '--watch', '--force'] },
        options: [
          ['--dev', "Leave out the checks and what the app's dev server does itself"],
          ['--frontend', 'With --dev: bundle the frontend all the same, for a packaged app, which has no dev server'],
          ['--release', 'Minify and leave out source maps, as a pack is published'],
          ['--codegen', 'Write src/__generated__/ and nothing else'],
          ['--watch', 'Build with --dev, then again on every change, until stopped'],
          ['--force', 'Build although nothing changed since the last build'],
        ],
        load: async () => (await import('./commands/build.ts')).buildCommand,
      },
      validate: {
        usage: '[--contents | --json]',
        takes: { flags: ['--contents', '--json'] },
        description: 'Check the pack in the current directory, and say what it declares and whether its build is current',
        options: [
          ['--contents', "Also list what a current build holds: each feature's events, and every compiled item with what it uses"],
          ['--json', 'All of it as one line of JSON'],
        ],
        load: async () => (await import('./commands/validate.ts')).validate,
      },
      dev: {
        usage: '[--host <path>] [profile flags]',
        description: 'Build, install, and watch this pack in an app',
        load: async () => (await import('./commands/dev.ts')).dev,
        detailedHelp: true,
      },
      drive: {
        usage: '[script|--eval <body>|--query <code>|--state] [options]',
        description: 'Drive an app with this pack as the subject',
        load: async () => (await import('./commands/drive.ts')).packDrive,
        detailedHelp: true,
      },
      test: {
        usage: '[--host <path>] [--contract] [--release] [--prebuilt] [runner args...]',
        description: "Run this pack's tests",
        load: async () => (await import('./commands/test.ts')).test,
        detailedHelp: true,
      },
      export: {
        usage: '[--out <dir>]',
        takes: { values: ['--out'] },
        description: 'Write an installable pack archive and checksum',
        load: async () => (await import('./commands/archive.ts')).exportPack,
        detailedHelp: true,
      },
      install: {
        usage: '<source> --host <path> [--profile <name>]',
        description: 'Install a pack into an app',
        load: async () => (await import('./commands/pack-install.ts')).install,
        detailedHelp: true,
      },
      uninstall: {
        usage: '<id> [--profile <name>]',
        description: 'Remove an installed pack',
        load: async () => (await import('./commands/pack-uninstall.ts')).uninstall,
      },
      list: {
        usage: '[--profile <name>] [--json]',
        description: 'List installed packs',
        load: async () => (await import('./commands/list.ts')).list,
      },
      clean: {
        takes: {},
        description: "Remove this pack's generated files and build output",
        load: async () => (await import('./commands/clean.ts')).clean,
        detailedHelp: true,
      },
    },
  },
} satisfies Record<string, Command>;

function help(command: Command, words: string[]): void {
  const name = ['apack', ...words].join(' ');
  console.log(`Usage: ${name}${command.children ? ' <command>' : command.usage ? ` ${command.usage}` : ''}\n\n${command.description}`);
  if (command.children) {
    console.log('\nCommands:');
    for (const [key, child] of Object.entries(command.children)) console.log(`  ${key.padEnd(20)} ${child.description}`);
  }
  if (command.children) console.log(`\nUse ${name} <command> --help for command help.`);
  if (command.options) console.log(`\nOptions:\n${command.options.map(([option, does]) => `  ${option.padEnd(18)} ${does}`).join('\n')}`);
}

export async function runCommand(args: string[]): Promise<void> {
  let command: Command = { description: 'apack — app and pack CLI', children: COMMANDS };
  const words: string[] = [];
  let rest = args;
  while (command.children) {
    const name = rest[0];
    if (!name || name === '--help' || name === '-h') return help(command, words);
    const child = command.children[name];
    if (!child) throw new Error(`Unknown command: ${['apack', ...words, name].join(' ')}. Use ${['apack', ...words].join(' ')} --help.`);
    words.push(name);
    command = child;
    rest = rest.slice(1);
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    if (!command.detailedHelp) return help(command, words);
    rest = rest.map((arg) => (arg === '-h' ? '--help' : arg));
  }
  if (command.takes && !rest.includes('--help')) refuseUndeclaredArgs(rest, command.takes, ['apack', ...words].join(' '));
  await (
    await command.load!()
  )(rest);
}
