import { object, text } from '@apackdev/sdk/define';

export const flowEvents = {
  'git.committed': object(
    {
      directory: text({ label: 'Folder' }),
      branch: text({ label: 'Branch' }),
      hash: text({ label: 'Commit' }),
      message: text({ label: 'Message' }),
    },
    { label: 'You made a commit', help: 'In the app. One made in a terminal, or by an agent, is not told of.' },
  ),
};
