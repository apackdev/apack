// What a recording needs before its first case: a Mac, whose system can keep a program from what is not its own, both programs,
// and nobody's settings that would reach into it. All that it starts is the two, for their versions, and as each case does.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { TestProject } from 'vitest/node';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import type { AgentIdentity } from '#features/agents/be/programs.ts';
import { claude } from '#features/agents/be/providers/claude-code/program.ts';
import { codex } from '#features/agents/be/providers/codex/program.ts';
import { findProgram } from '#features/code/be/utils/find-program.ts';
import { AGENT_IDS } from '../agent-programs.ts';
import { installRealAgents, type RealPrograms } from './install.ts';
import { dropUnnamed } from './recording.ts';

/** Where whoever manages a computer sets both programs up for everybody on it */
const MANAGED = ['/Library/Application Support/ClaudeCode', '/etc/codex', '/Library/Managed Preferences'];

const pack = path.resolve(import.meta.dirname, '../../..');

export default async function start(project: TestProject): Promise<() => void> {
  if (process.platform !== 'darwin') throw new Error('The agents are recorded on a Mac alone');
  const managed = MANAGED.filter((place) => fs.existsSync(place));
  if (managed.length > 0)
    throw new Error(`Both agents would take settings from ${managed.join(' and ')}, so no recording can be made here`);

  const ask = async (command: string, ...args: string[]) => (await execFileWhileWorking(command, args)).stdout.trim();
  const real: RealPrograms = {
    programs: { 'claude-code': programOf(claude), codex: programOf(codex) },
    person: {
      names: [os.userInfo().username, await ask('id', '-F'), os.hostname().split('.')[0], await ask('scutil', '--get', 'ComputerName')],
      home: fs.realpathSync(os.homedir()),
      host: os.hostname(),
    },
    // Not where a variable has it: what Codex runs may write in the folder for temporary files that everybody shares
    stages: fs.realpathSync(await ask('getconf', 'DARWIN_USER_TEMP_DIR')),
    raw: path.join(pack, '.apack', 'tests', 'recordings'),
    recorded: path.join(pack, 'tests', '_support', 'recorded-agents'),
  };
  const stage = fs.mkdtempSync(path.join(real.stages, 'agents-'));
  for (const name of ['project', 'claude-home', 'codex-home']) fs.mkdirSync(path.join(stage, name));
  const agents = await installRealAgents(stage, real);
  try {
    for (const id of AGENT_IDS) {
      const { stdout } = await execFileWhileWorking(agents.paths[id], ['--version'], { cwd: path.join(stage, 'project') });
      const [version] = /\d+\.\d+\.\d+/.exec(stdout) ?? [];
      if (!version) throw new Error(`${id} says no version: ${stdout}`);
      real.programs[id].version = version;
    }
  } finally {
    agents.close();
    fs.rmSync(stage, { recursive: true });
  }
  project.provide('agents.real', real);
  const which = AGENT_IDS.map((id) => `${id} ${real.programs[id].version}`).join(' and ');
  console.log(`Recording ${which}`);
  return () => {
    for (const id of AGENT_IDS) dropUnnamed(path.join(real.recorded, id, real.programs[id].version));
    console.log(`What they said is in ${real.recorded}, and all of it as it came in ${real.raw}`);
  };
}

/** The program that is installed here, by the path of the file that is run */
function programOf({ name, program }: AgentIdentity): RealPrograms['programs']['codex'] {
  const found = findProgram(program);
  if (!path.isAbsolute(found)) throw new Error(`${name} is not where its installers put it: \`${program.install}\``);
  const file = fs.realpathSync(found);
  const isScript = /\.[cm]?js$/.test(file);
  return { command: isScript ? process.execPath : file, before: isScript ? [file] : [], version: '' };
}
