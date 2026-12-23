import { bool, list, nullable, object, optional, record, text } from '@apackdev/sdk/define';

export const settings = {
  hotkeys: record(nullable(object({ key: text(), modifiers: list(text()), global: optional(bool()) })), {
    default: { executeQuery: { key: 'Enter', modifiers: ['cmd'] } },
  }),
};
