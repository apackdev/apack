// A short answer from an agent, outside any thread: a commit message, a database query, a recap.
import { tmpdir } from 'node:os';
import { agentOfShortAnswers } from './defaults.ts';
import type { OneOff } from './provider.ts';

/** Asks the agent that gives short answers. It has no tools, and no folder of the user's to look in */
export async function askOnce(question: Omit<OneOff, 'cwd'>): Promise<string> {
  const agent = agentOfShortAnswers();
  const answer = await agent.ask({ ...question, cwd: tmpdir() });
  if (!answer.trim()) throw new Error(`${agent.name} gave no answer`);
  return answer.trim();
}
