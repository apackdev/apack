import { choice, nullable, object, text } from '@apackdev/sdk/define';

const states = choice({
  options: { idle: 'At rest', working: 'Working', blocked: 'Waiting for you', done: 'Done', error: 'Failed' },
  label: 'State',
});

export const flowEvents = {
  'terminal.status': object(
    {
      app: nullable(text({ label: 'Program', help: 'By its own name: codex, claude-code' })),
      state: states,
      previous: nullable(states),
      kind: nullable(choice({ options: ['permission', 'question', 'auth'], label: 'What it waits for' })),
      terminalId: text({ label: 'Terminal' }),
      id: text({ label: 'Which of its reports', help: 'Empty for the program itself' }),
    },
    { label: 'A program in a terminal changed its state', help: 'It says so itself: an agent that waits for you, for one.' },
  ),
};
