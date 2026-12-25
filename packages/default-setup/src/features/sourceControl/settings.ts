import { bool, list, number, text } from '@apackdev/sdk/define';

export const settings = {
  gitPath: text({
    label: 'Git path',
    help: 'Leave empty to use the Git that apack finds in the usual places.',
    placeholder: 'Found automatically',
    default: '',
  }),
  autoFetchRemote: bool({
    label: 'Fetch automatically',
    help: 'Regularly checks the remote for new commits.',
    default: false,
  }),
  autoFetchIntervalSeconds: number({
    label: 'Fetch interval',
    help: 'How often to check when automatic fetching is on.',
    default: 180,
    min: 60,
    step: 1,
    unit: 'seconds',
  }),
  trailersRemovedOnCommit: list(text({ placeholder: 'Signed-off-by', pattern: '^[A-Za-z0-9-]+$' }), {
    label: 'Trailers removed on commit',
    help: 'Trailers are lines at the end of a commit message, such as “Co-authored-by: …”. Those with one of these keys are left out when you commit or amend in Source control.',
    default: ['Co-authored-by'],
  }),
  logGitCommands: bool({
    label: 'Log Git commands',
    help: 'Writes every Git command that apack runs to the log, with how long it took and whether it succeeded.',
    default: false,
  }),
};
