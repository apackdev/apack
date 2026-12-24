import { state } from '../../../__generated__/state.ts';
import type { Contract as SystemContract } from '../be/contract.ts';
import type { Contract } from './contract.ts';

export default state<{ data: Contract['state'] }, Contract['inbox']['pack'] | SystemContract['outgoing']>()({
  data: { open: null, filter: {} },
  on: { 'TAB.OPEN': ({ tab }) => ({ data: { open: tab } }), 'NOTE.RENAMED': () => undefined },
});
