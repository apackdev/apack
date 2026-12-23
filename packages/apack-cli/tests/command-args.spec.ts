// An argument a command ignores reads as one it obeyed: `apack pack release --dryrun` would push a real release.
//
// Nothing here runs a command: each one's module is replaced before it is asked, and `release` and `profiles`, which
// check what the tree can't, are asked through the functions that only read their arguments. A check that stopped
// refusing would otherwise act on this machine's apps and data directories.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMANDS, runCommand, type Command } from '../src/command-tree.ts';
import { refuseUndeclaredArgs } from '../src/command-args.ts';
import { add } from '../src/commands/add.ts';
import { releaseRequest } from '../src/commands/release.ts';
import { profilesRequest } from '../src/commands/profiles.ts';
import { validateName } from '../src/commands/add/write.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Every command that runs something, with the words that reach it */
function leaves(commands: Record<string, Command>, words: string[] = []): Array<{ name: string; command: Command }> {
  return Object.entries(commands).flatMap(([word, command]) =>
    command.children ? leaves(command.children, [...words, word]) : [{ name: [...words, word].join(' '), command }],
  );
}
const commands = leaves(COMMANDS);
const declaring = commands.filter(({ command }) => command.takes).map(({ name }) => name);

describe('what a command takes', () => {
  // A command added without `takes` lands here, to be given one or to be named as refusing its own leftovers
  it('is declared, except by the commands whose own parser refuses the rest', () => {
    expect(commands.filter(({ command }) => !command.takes).map(({ name }) => name)).toEqual([
      'install',
      'upgrade',
      'uninstall',
      'open',
      'logs',
      'status',
      'doctor',
      'db',
      'profiles',
      'pack add',
      'pack install',
      'pack replace',
      'pack restore',
      'pack uninstall',
      'pack upgrade',
      'pack outdated',
      'pack list',
      'pack dev',
      'pack drive',
      'pack test',
    ]);
  });

  it.each(declaring)('is all that apack %s accepts, refused before the command loads', async (name) => {
    const { command } = commands.find((entry) => entry.name === name)!;
    const load = vi.spyOn(command as Required<Command>, 'load').mockResolvedValue(async () => {});
    await expect(runCommand([...name.split(' '), '--no-such-option'])).rejects.toThrow(
      `Unknown option --no-such-option. See apack ${name} --help.`,
    );
    await expect(runCommand([...name.split(' '), 'one', 'two'])).rejects.toThrow('Unexpected argument');
    expect(load).not.toHaveBeenCalled();
  });

  it('says a path given to pack validate is not an option it mistyped', async () => {
    vi.spyOn(COMMANDS.pack.children.validate, 'load').mockResolvedValue(async () => {});
    await expect(runCommand(['pack', 'validate', '/no/such/dir'])).rejects.toThrow(
      'Unexpected argument /no/such/dir: apack pack validate takes options only',
    );
  });
});

describe('refuseUndeclaredArgs', () => {
  const refuse =
    (...args: string[]) =>
    () =>
      refuseUndeclaredArgs(args, { flags: ['--force'], values: ['--out'], words: 1 }, 'apack demo');

  it.each([[['--force', 'name', '--out', 'dir']], [['--out=a=b']], [['--out', '- a list item']], [['--out=--force']], [[]]])(
    'takes %j',
    (args) => {
      expect(refuse(...args)).not.toThrow();
    },
  );

  it.each([
    [['--out'], '--out needs a value'],
    [['--out', '--force'], '--out needs a value'],
    [['--force=yes'], 'Unknown option --force=yes'],
    [['--forc', '-x'], 'Unknown options --forc, -x. See apack demo --help.'],
    [['a', 'b'], 'Unexpected argument b. See apack demo --help.'],
  ])('refuses %j', (args, message) => {
    expect(refuse(...args)).toThrow(message);
  });
});

describe('apack pack add', () => {
  const manifest = { id: 'demo', name: 'Demo', version: '1.0.0' };
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-command-args-'));
    fs.writeFileSync(path.join(root, 'apack.json'), JSON.stringify(manifest));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    [['feature', 'notes', '--description', 'Manage notes.', '--systemonly']],
    [['step', 'my-step', '--triger']],
    [['artifact', 'chart', '--ikon', 'Box']],
    [['block', 'rating', '--inputs']],
    [['action', 'greet', '--categry', 'x']],
    [['prompt', 'greet', 'again']],
    [['flow', 'start', 'again']],
    [['command', 'standup', '--placholder', 'Topic']],
    [['document', 'guide', '--foldr', 'x']],
    [['service', 'cache', '--featur', 'x']],
    [['migration', '0.2.0', '--ap']],
  ])('refuses %j, leaving the pack as it was', async (args) => {
    await expect(add(args)).rejects.toThrow(/^(?:Unknown option|Unexpected argument)/);
    expect(fs.readdirSync(root)).toEqual(['apack.json']);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'apack.json'), 'utf-8'))).toEqual(manifest);
  });

  it('reads a value written with an equals sign', async () => {
    await add(['action', 'greet', '--category=social']);
    expect(fs.readFileSync(path.join(root, 'src/content/actions/social/greet.ts'), 'utf-8')).toContain("category: 'social'");
  });

  it.each(['feature', 'step', 'artifact', 'block', 'action', 'prompt', 'flow', 'command', 'document', 'service', 'migration'])(
    'prints the help of %s outside a pack',
    async (entity) => {
      fs.rmSync(path.join(root, 'apack.json'));
      await add([entity, '--help']);
      expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain(`Usage: apack pack add ${entity}`);
    },
  );
});

describe('apack pack release', () => {
  it('reads what it is asked for', () => {
    expect(releaseRequest([])).toMatchObject({ publish: false, bump: 'patch', beta: false, dryRun: false });
    expect(releaseRequest(['--beta', 'minor', '--skip-e2e'])).toEqual({
      publish: false,
      bump: 'minor',
      beta: true,
      dryRun: false,
      local: false,
      skipTests: false,
      skipE2e: true,
    });
    expect(releaseRequest(['--dry-run', 'publish', '--dir', 'out'])).toEqual({ publish: true, dir: 'out', dryRun: true });
    expect(releaseRequest(['publish', '--dir=publish'])).toEqual({ publish: true, dir: 'publish', dryRun: false });
    expect(releaseRequest(['--dir', 'publish', 'publish'])).toEqual({ publish: true, dir: 'publish', dryRun: false });
  });

  it.each([
    [['minro'], 'Unknown release "minro": use patch, minor, major or publish.'],
    [['publish', '--local'], 'apack pack release publish takes only --dir and --dry-run, not --local.'],
    [['minor', '--dir', 'out'], '--dir belongs to apack pack release publish.'],
  ])('refuses %j', (args, message) => {
    expect(() => releaseRequest(args)).toThrow(message);
  });
});

describe('apack profiles', () => {
  it.each([
    [['stop', 'demo', '--all'], 'takes names or --all, not both'],
    [['trim', '--all'], 'Unknown option --all. See apack profiles trim'],
    [['rm', 'demo', '--sizes'], 'Unknown option --sizes'],
    [['new', '-x'], 'Unknown option -x'],
    [['--leaked'], 'Unknown option --leaked'],
    [['purge'], 'Unknown subcommand "purge"'],
    [['constructor'], 'Unknown subcommand "constructor"'],
  ])('refuses %j', (args, message) => {
    expect(() => profilesRequest(args)).toThrow(message);
  });

  it('reads the options each subcommand takes', () => {
    expect(profilesRequest(['stop', '--all'])).toEqual({ subcommand: 'stop', rest: [], flags: ['--all'] });
    expect(profilesRequest(['--sizes', '--json'])).toEqual({ subcommand: undefined, rest: [], flags: ['--sizes', '--json'] });
  });
});

describe('a scaffold name', () => {
  // The casings a template is rendered with take each word's first letter, which an empty word has none of
  it.each(['demo-', 'demo--pack', '-demo', 'Demo', 'a_b'])('refuses %s', (name) => {
    expect(() => validateName(name, 'Prompt')).toThrow(/Prompt name must be lowercase/);
  });
  it.each(['demo', 'demo-pack', 'v2-3d'])('takes %s', (name) => {
    expect(() => validateName(name, 'Prompt')).not.toThrow();
  });
});
