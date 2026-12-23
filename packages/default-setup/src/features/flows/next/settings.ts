import { bool } from '@apackdev/sdk/define';

export const settings = {
  isPaused: bool({
    default: false,
    label: 'Pause all flows',
    help: 'Holds every run before its next step, and what happens until flows go on. A schedule that comes meanwhile is missed.',
  }),
};
