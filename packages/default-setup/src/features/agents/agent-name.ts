import { useFeature, useSettings } from '#generated/fe.ts';

/** What an agent is called, by its id: what the settings say, else what it calls itself */
export function useAgentName(): (id: string) => string {
  const agents = useFeature('agents').view.agents();
  const { value: settings } = useSettings('agents');
  return (id) => settings.value?.agents[id]?.name || agents.data?.find((agent) => agent.id === id)?.name || id;
}
