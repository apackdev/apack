import { bool } from '@apackdev/sdk/define';

export const settings = {
  isPaused: bool({
    default: false,
    label: 'Pause all flows',
    help: 'Runs wait before their next step, and new events wait too, until you resume. Scheduled runs are skipped meanwhile.',
  }),
};
