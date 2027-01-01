// Whether an agent can be talked to, for the screens that ask it and say what came of it.
import { reactive, readonly } from 'vue';
import { useFeature } from '#generated/fe.ts';
import type { CheckedAgent } from '#features/agents/be/setup.ts';

/** What came of looking for an agent: it is there, or why it can not be started */
export type AgentCheck = ({ isThere: true } & CheckedAgent) | { isThere: false; why: string };

/** Looks for agents, by their ids. Of one that was not looked for there is nothing */
export function useAgentChecks() {
  const { run } = useFeature('agents');
  const checks = reactive<Record<string, AgentCheck | 'checking'>>({});
  return {
    checks: readonly(checks),
    /** Answers what came of it, which `checks` says too by then */
    async check(agent: string): Promise<AgentCheck> {
      checks[agent] = 'checking';
      const outcome = await run.check({ agent });
      const came: AgentCheck = outcome.ok ? { isThere: true, ...outcome.value } : { isThere: false, why: outcome.failure.message };
      checks[agent] = came;
      return came;
    },
  };
}
