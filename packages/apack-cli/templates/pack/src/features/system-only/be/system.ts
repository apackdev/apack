import type { SystemOf } from '@apackdev/sdk/define';
import type { ContractAsks, NormalizeAsks } from '@apackdev/sdk/events';
import { state } from '#generated/state.ts';
import type { Contract } from './contract.ts';

// For what goes on over time. It is asked as a command is: `ask('__FEATURE__', 'status')`, or `run.status()` in a page
export const __FEATURE__System: SystemOf<Contract> = state<{}, never, NormalizeAsks<ContractAsks<Contract>>>()({
  answers: {
    status: () => ({ ready: true }),
  },
});
