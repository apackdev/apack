// The recordings of the real agents (`npm run record:agents`), and the check that holds the fakes against them: each spec that
// plays them by `agentsAtWork` ends with it, and one that says what neither agent does is found out.
import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGENT_IDS, type AgentId, type JournalEntry } from '../../../_support/agent-programs.ts';
import { fictionIn } from '../../../_support/recorded-agents.ts';
import { AGENTS } from './_support/chats.ts';
import { recordingsOf } from './_support/replay.ts';

describe.each(AGENT_IDS.flatMap(recordingsOf))('what was recorded of $agent $version', ({ folder, cases }) => {
  it('has nothing in it that the check on the fakes would not take', () => {
    expect(cases.flatMap(({ name, entries }) => fictionIn(entries).map((what) => `${name}: ${what}`))).toEqual([]);
  });

  it('has each long line once, and none that no case has', () => {
    const named = new Set(cases.flatMap(({ long }) => long.map((file) => basename(file))));
    expect(readdirSync(join(folder, 'long')).sort()).toEqual([...named].sort());
  });
});

it.each(AGENTS)('has the oldest version of $provider.name that the app works with', ({ provider: { id, program } }) => {
  const [oldest] = recordingsOf(id as AgentId);
  expect(program.oldest).toBe(oldest.version);
});

describe('what no real agent says, or takes', () => {
  const started = (agent: AgentId, ...args: string[]) => ({ pid: 1, agent, args });

  it.each<[string, AgentId, Omit<JournalEntry, 'pid'>, string]>([
    ['a kind of line', 'claude-code', { said: { type: 'rumour' } }, 'said<rumour>'],
    ['a part of a line', 'claude-code', { said: { type: 'result', subtype: 'success', mood: 1 } }, 'said<result><success>.mood: number'],
    [
      'a value of another type',
      'claude-code',
      { said: { type: 'result', subtype: 'success', result: 1 } },
      'said<result><success>.result: number',
    ],
    [
      'a word that the app goes by',
      'claude-code',
      { said: { type: 'system', subtype: 'status', status: 'bored' } },
      'said<system><status>.status: "bored"',
    ],
    ['what it is told', 'claude-code', { told: { type: 'user', loudly: true } }, 'told<user>.loudly: boolean'],
    ['what it prints', 'claude-code', { printed: '{"loggedOut":true}' }, 'printed.loggedOut: boolean'],
    [
      'a kind of line',
      'codex',
      { said: { method: 'turn/rumour', params: {} } },
      'said turn/rumour of a kind it doesn\'t have: {"method":"turn/rumour","params":{}}',
    ],
    [
      'a part of a line',
      'codex',
      { told: { id: 1, method: 'thread/read', params: { threadId: '1', loudly: true } } },
      'told thread/read.params.loudly',
    ],
    [
      'a value of another type',
      'codex',
      { told: { id: 1, method: 'thread/read', params: { threadId: 1 } } },
      'told thread/read.params.threadId: integer',
    ],
    ['what it prints', 'codex', { printed: '{"type":"turn.rumour"}' }, 'printed<turn.rumour>'],
  ])('is found out: %s, of %s', (_, agent, entry, what) => {
    expect(fictionIn([started(agent), { pid: 1, ...entry }])).toContain(`${agent} ${what}`);
  });

  it.each<[AgentId, string[], string]>([
    ['claude-code', ['rumour', 'mcp', 'list'], 'rumour'],
    ['claude-code', ['mcp', 'rumour'], 'mcp rumour'],
    ['claude-code', ['--setting-sources', 'user', 'mcp', 'rumour'], 'mcp rumour'],
    ['codex', ['rumour', '--json'], 'rumour'],
  ])('is found out: a command of %s, %j', (agent, args, command) => {
    expect(fictionIn([started(agent, ...args)])).toEqual([`${agent} started with ${command}`]);
  });

  it.each(AGENT_IDS)('is found out: an option of %s', (agent) => {
    expect(fictionIn([started(agent, '--json', '--loudly=1')])).toContain(`${agent} started with --loudly`);
  });

  it.each<[AgentId, Record<string, unknown>, Record<string, unknown>, string]>([
    [
      'claude-code',
      { type: 'control_request', request_id: '1', request: { subtype: 'set_permission_mode', mode: 'plan' } },
      { type: 'control_response', response: { subtype: 'success', request_id: '1', response: { rumour: 1 } } },
      'said in answer to set_permission_mode<control_response>.response<success>.response.rumour: number',
    ],
    [
      'codex',
      { id: 1, method: 'thread/read', params: { threadId: '1' } },
      { id: 1, result: { rumour: 1 } },
      'said in answer to thread/read.rumour',
    ],
  ])('is found out: an answer of %s, by what it was asked', (agent, told, said, what) => {
    expect(fictionIn([started(agent), { pid: 1, told }, { pid: 1, said }])).toEqual([`${agent} ${what}`]);
  });
});
