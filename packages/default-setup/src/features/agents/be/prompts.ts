// What the agents are asked and told that the user may change: prompts among the scripts.
import type { PromptAnswer } from '@apackdev/sdk/define';
import { packId } from '#generated/ref.ts';
import { scripts } from '#features/scripts/services.ts';

export type AgentPrompt = 'commit-message' | 'recap' | 'advice-planning' | 'advice-editing';

/** What one says now. One that the user emptied says nothing */
export async function promptText(name: AgentPrompt, params: Record<string, unknown> = {}): Promise<string> {
  const answer = (await scripts.run(`${packId}/${name}`, params)) as PromptAnswer | undefined;
  if (answer === undefined) return '';
  return (typeof answer === 'string' ? answer : answer.map(({ content }) => content).join('\n\n')).trim();
}
