import { choice, nullable, object, text } from '@apackdev/sdk/define';

const status = (label: string) =>
  choice({ options: { idle: 'Idle', working: 'Working', blocked: 'Waiting for you', done: 'Finished', error: 'Failed' }, label });

export const flowEvents = {
  'terminal.status': object(
    {
      app: nullable(text({ label: 'Program', help: 'The name the program gives itself, such as codex or claude-code.' })),
      state: status('Status'),
      previous: nullable(status('Previous status')),
      kind: nullable(choice({ options: { permission: 'Permission', question: 'An answer', auth: 'Sign-in' }, label: 'What it needs' })),
      terminalId: text({ label: 'Terminal' }),
      id: text({ label: 'Task', help: 'The part of the program that reported it. Empty for the program itself.' }),
    },
    { label: "A terminal program's status changed", help: 'For example, a coding agent finished or needs your permission.' },
  ),
};
