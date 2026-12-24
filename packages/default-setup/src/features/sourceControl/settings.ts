import { bool, list, number, text } from '@apackdev/sdk/define';

export const settings = {
  gitPath: text({
    label: 'Path of Git',
    help: 'Use the Git at this path. Left empty, apack looks for it where it is usually installed.',
    placeholder: 'Found by itself',
    default: '',
  }),
  autoFetchRemote: bool({
    label: 'Auto-fetch remote',
    help: 'Look for new commits to pull from time to time.',
    default: false,
  }),
  autoFetchIntervalSeconds: number({
    label: 'Fetch interval',
    help: 'How often to look, while auto-fetch is on.',
    default: 180,
    min: 60,
    step: 1,
    unit: 'seconds',
  }),
  trailersRemovedOnCommit: list(text({ placeholder: 'Signed-off-by', pattern: '^[A-Za-z0-9-]+$' }), {
    label: 'Trailers removed on commit',
    help: 'Lines at the end of a commit message with one of these keys, such as Co-authored-by:, are left out of what the panel commits or amends. The panel lists them under the message.',
    default: ['Co-authored-by'],
  }),
  logGitCommands: bool({
    label: 'Log git commands',
    help: 'Write every git command the panel runs to the app’s log, with how long it took and whether it worked.',
    default: false,
  }),
};
