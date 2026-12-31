// The first time the app is opened: whether the agents can be talked to, what the user did with them already, and taking
// that in.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AppSettings } from '@apackdev/sdk';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact } from '#generated/ears.ts';
import { broadcast } from '#generated/events.ts';
import { services } from '@apackdev/sdk/services';
import { settingsOf } from '#generated/settings.ts';
import { workFrom } from './defaults.ts';
import { importSessions } from './import.ts';
import { programOf } from './programs.ts';
import type { AgentProvider, SessionSummary } from './provider.ts';
import { agentProviders } from './providers/index.ts';
import { AgentOutdated, assertNewEnough } from './versions.ts';

/** How many of an agent's sessions are looked at, the last used first */
const LATELY = 50;

export interface CheckedAgent {
  /** What it is started by */
  program: string;
  /** What is wrong and what updates it, where it is too old to take anything. Nothing else is known of it then */
  outdated?: { what: string; update: string };
  /** Who is signed in to it; absent where nobody is */
  account?: string;
  /** Why it could not say who is signed in */
  problem?: string;
}

/** Looks for an agent, and asks it who is signed in. Rejects with what is wrong, in words for the user, where it can't be started */
export async function checkAgent(agent: AgentProvider, signal: AbortSignal): Promise<CheckedAgent> {
  const program = programOf(agent);
  try {
    await assertNewEnough(agent, undefined, signal);
  } catch (error) {
    if (!(error instanceof AgentOutdated)) throw error;
    return { program, outdated: { what: error.what, update: error.update } };
  }
  return agent.account().then(
    (account) => ({ program, account }),
    (error) => ({ program, problem: errorMessage(error) }),
  );
}

export interface FoundFolder {
  path: string;
  /** How many sessions each agent has there, by its id */
  sessions: Record<string, number>;
}

/** An agent's sessions of lately. One that is not installed has none */
const sessionsOfLate = ({ sessions }: AgentProvider): Promise<SessionSummary[]> => sessions.list({ limit: LATELY }).catch(() => []);

/** The folders the user worked in with the agents lately, the last one first */
export async function findFolders(): Promise<FoundFolder[]> {
  const lists = await Promise.all(
    agentProviders().map(async (agent) => (await sessionsOfLate(agent)).map((session) => ({ agent: agent.id, ...session }))),
  );
  const folders = new Map<string, FoundFolder>();
  for (const { agent, cwd } of lists.flat().toSorted((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))) {
    if (!cwd || !fs.existsSync(cwd)) continue;
    const folder = folders.get(cwd) ?? { path: cwd, sessions: {} };
    folder.sessions[agent] = (folder.sessions[agent] ?? 0) + 1;
    folders.set(cwd, folder);
  }
  return [...folders.values()];
}

export interface SetUpArgs {
  /** The folders of the user's projects, in the first of which the app works */
  folders: string[];
  /** The agents whose sessions of lately in those folders are made threads of, by their ids */
  importFrom: string[];
  /** The agent of new threads, by its id */
  agent?: string;
}

export interface SetUp {
  threads: number;
  /** How many sessions could not be read */
  failed: number;
}

/** Sets the app up as the user chose, which it asks for no more then. One that was cut short is done over */
export async function setUp({ folders, importFrom, agent }: SetUpArgs, signal: AbortSignal): Promise<SetUp> {
  const imported = await Promise.all(
    agentProviders()
      .filter(({ id }) => importFrom.includes(id))
      .map(async (each) => {
        const sessions = (await sessionsOfLate(each)).filter(({ cwd }) => cwd !== undefined && folders.includes(cwd));
        return importSessions(each, sessions, { signal });
      }),
  );
  signal.throwIfAborted();
  transact(() => {
    if (folders.length > 0) {
      addProjects(folders);
      workFrom(folders[0]);
    }
    if (agent !== undefined) settingsOf('agents').set({ path: ['defaultAgent'], value: agent });
    services.onboarding.complete();
  });
  broadcast('host/application', { type: 'ONBOARDING_COMPLETE' });
  return {
    threads: imported.reduce((sum, { threads }) => sum + threads.length, 0),
    failed: imported.reduce((sum, { failed }) => sum + failed, 0),
  };
}

/** Has each of these folders be a project of the user's, where it is in none yet */
function addProjects(folders: readonly string[]): void {
  const { projects } = services.settings.get<AppSettings>({ kind: 'app' });
  const known = new Set(projects.flatMap(({ directories }) => directories));
  const added = folders
    .filter((folder) => !known.has(folder))
    .map((folder) => ({ name: path.basename(folder) || folder, directories: [folder], color: '#3B82F6' }));
  services.settings.set({ kind: 'app' }, ['projects'], [...projects, ...added]);
}
