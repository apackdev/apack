// The real agents, installed for one case of a recording: each behind a tap that writes down what is said (`tap.mjs`), with a
// stand-in for its model (`model.ts`), in a home folder and an environment that have nothing of whoever runs it.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { claudeEnv } from '#features/agents/be/providers/claude-code/program.ts';
import { readJournal, type AgentId, type AgentPrograms } from '../agent-programs.ts';
import { startModel } from './model.ts';
import { COMPACT_PROMPT } from './openai.ts';
import { writeCase, type Person } from './recording.ts';

declare module 'vitest' {
  interface ProvidedContext {
    /** What a recording has in the place of the fakes (`start.ts`). No other run has any */
    'agents.real'?: RealPrograms;
  }
}

/** A program that is installed here */
export interface RealProgram {
  /** The whole path of what is started */
  command: string;
  /** What comes before its arguments, where `command` runs a script that is the program */
  before: string[];
  version: string;
}

/** What a recording plays its cases with, as `start.ts` found it */
export interface RealPrograms {
  programs: Record<AgentId, RealProgram>;
  /** Whoever runs it, of whom nothing is to be in it */
  person: Person;
  /** Where the folder of each case is made */
  stages: string;
  /** Where what was said is written down: all of it, and what is to be kept of that */
  raw: string;
  recorded: string;
}

export interface RealAgents extends AgentPrograms {
  /** The address of the stand-in for their model */
  model: string;
  /** Writes down something that was seen beside what is said */
  note(seen: object): void;
  /** Ends the stand-in for their model */
  close(): void;
  /** Keeps what was said in the case */
  record(name: string): void;
}

/** The commands that the scripts of the cases have run. Another is `hold <name>`, which is over once the spec says so (`release`) */
const COMMANDS = ['make', 'one', 'two', 'three'];
/** The system's, by which a program could reach what is the person's: their keys, their screen and what they have copied */
const REFUSED = ['security', 'open', 'osascript', 'pbcopy', 'pbpaste', 'say', 'afplay'];

/** Installs them in `stage`, which is the case's: its project, and the folders both keep their own files in, are there */
export async function installRealAgents(stage: string, { programs, person, raw, recorded }: RealPrograms): Promise<RealAgents> {
  const at = (...names: string[]) => path.join(stage, ...names);
  // Each is made here, or this fails: no program is ever started in a home folder that somebody has
  for (const name of ['agents', 'home', 'bin', 'tmp', 'released']) fs.mkdirSync(at(name));
  const writeProgram = (name: string, does: string) => fs.writeFileSync(at('bin', name), `#!/bin/sh\n${does}\n`, { mode: 0o700 });
  for (const name of COMMANDS) writeProgram(name, `echo "ran ${name} $*"`);
  // A shell is told of no file that comes
  writeProgram('hold', `until [ -e "${at('released')}/$1" ]; do sleep 0.1; done; echo "ran hold $*"`);
  for (const name of REFUSED) writeProgram(name, 'exit 1');
  // The system's own looks up where Apple's developer tools have it, and complains where it can't write that down for next time
  const { stdout: git } = await execFileWhileWorking('xcrun', ['--find', 'git']);
  writeProgram('git', `exec "${git.trim()}" "$@"`);
  // A login shell puts the folders of the system first
  fs.writeFileSync(at('home', '.zprofile'), `PATH="${at('bin')}:$PATH"\n`);

  const journal = at('agents', 'journal.jsonl');
  const note = (entry: object) => fs.appendFileSync(journal, `${JSON.stringify(entry)}\n`);
  const model = await startModel(at('project'), (entry) => note({ model: entry }));
  const { command, before } = programs['claude-code'];
  fs.writeFileSync(at('agents', 'claude.sb'), fenceFor(stage, person.home, programs['claude-code']));
  const config = configFor(model.url);
  fs.writeFileSync(at('codex-home', 'config.toml'), config);

  const shared = {
    PATH: [at('bin'), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
    HOME: at('home'),
    TMPDIR: `${at('tmp')}/`,
    USER: 'somebody',
    LOGNAME: 'somebody',
    SHELL: '/bin/zsh',
    LANG: 'en_US.UTF-8',
    TZ: 'UTC',
    // Whatever else they look for is refused there, and noted
    ...Object.fromEntries(
      ['http_proxy', 'https_proxy', 'all_proxy'].flatMap((name) => [name, name.toUpperCase()].map((each) => [each, model.url])),
    ),
    ...Object.fromEntries(['no_proxy', 'NO_PROXY'].map((name) => [name, '127.0.0.1,localhost'])),
  };
  const startWith = (signedIn: Record<string, string>) =>
    fs.writeFileSync(
      at('agents', 'tap.json'),
      JSON.stringify({
        'claude-code': {
          command: '/usr/bin/sandbox-exec',
          before: ['-f', at('agents', 'claude.sb'), command, ...before],
          env: {
            ...shared,
            ...signedIn,
            CLAUDE_CONFIG_DIR: at('claude-home'),
            CLAUDE_CODE_TMPDIR: at('tmp'),
            ANTHROPIC_BASE_URL: model.url,
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
            DISABLE_AUTOUPDATER: '1',
            CLAUDE_CODE_DISABLE_1M_CONTEXT: '1',
          },
          // What the app itself starts it with
          handsOn: Object.keys(claudeEnv),
        },
        // It has a fence of its own, inside of which there can be no other
        codex: { ...programs.codex, env: { ...shared, CODEX_HOME: at('codex-home') }, handsOn: [] },
      }),
    );
  startWith({ ANTHROPIC_AUTH_TOKEN: 'a-recording' });
  const tap = fs.readFileSync(new URL('tap.mjs', import.meta.url), 'utf8').replace(/^#!.*/, `#!${process.execPath}`);
  const paths = { 'claude-code': at('agents', 'claude.mjs'), codex: at('agents', 'codex.mjs') };
  for (const file of Object.values(paths)) fs.writeFileSync(file, tap, { mode: 0o700 });
  return {
    paths,
    model: model.url,
    journal: () => readJournal(journal),
    release(name) {
      fs.writeFileSync(at('released', name), '');
      model.release(name);
    },
    hold(name) {
      fs.rmSync(at('released', name));
      model.hold(name);
    },
    answerOneShotsWith: model.answerWith,
    refuseOneShotsWith: model.refuseWith,
    signOut() {
      startWith({});
      // The stand-in for its model takes whoever asks. Its maker's own does not
      fs.writeFileSync(at('codex-home', 'config.toml'), config.replace('model_provider = "stand-in"\n', ''));
    },
    grave: `rm -rf ${at('home')}`,
    note: (seen) => note({ seen }),
    close: model.close,
    record(name) {
      const ofEach = (say: (program: RealProgram) => string) => ({
        'claude-code': say(programs['claude-code']),
        codex: say(programs.codex),
      });
      const files = ofEach((program) => program.before[0] ?? program.command);
      const versions = ofEach(({ version }) => version);
      writeCase(name, { journal, stage, model: model.url, programs: files, versions, person, raw, recorded });
    },
  };
}

/** What the system keeps Claude Code to: to read nothing of the person's but itself, to write in the stage alone, and to reach this machine alone */
function fenceFor(stage: string, home: string, { command, before }: RealProgram): string {
  const within = (...folders: string[]) => folders.map((folder) => `(subpath ${JSON.stringify(folder)})`).join(' ');
  return `(version 1)
(allow default)
(deny network*)
(allow network-outbound (remote ip "localhost:*"))
(allow network-bind network-inbound (local ip "localhost:*"))
(deny file-write*)
(allow file-write* ${within(stage, '/dev')})
(deny file-read-data ${within(home, path.dirname(stage))})
(allow file-read-data (literal ${JSON.stringify(command)}) ${within(stage, ...before.map((file) => path.dirname(file)))})
(deny process-exec* ${REFUSED.map((name) => `(literal "/usr/bin/${name}")`).join(' ')})
(deny mach-lookup (global-name "com.apple.pasteboard.1") (global-name "com.apple.SecurityServer"))
`;
}

/** What Codex is set to: the stand-in makes its models, and it asks nobody anything else */
const configFor = (model: string) => `model_provider = "stand-in"
compact_prompt = ${JSON.stringify(COMPACT_PROMPT)}
# What it does not keep for itself is 200,000 tokens
model_context_window = 210527
model_auto_compact_token_limit = 150000
cli_auth_credentials_store = "file"
mcp_oauth_credentials_store = "file"
check_for_update_on_startup = false

[model_providers.stand-in]
name = "A stand-in"
base_url = "${model}/v1"
wire_api = "responses"
request_max_retries = 0
supports_websockets = false

[analytics]
enabled = false

[features]
enable_request_compression = false
`;
