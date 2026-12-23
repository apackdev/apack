import { bool, choice, list, number, object, text } from '../../../../../../src/define/index.ts';

export const settings = {
  recentLimit: number({ default: 20, min: 1, step: 1, label: 'Recent notes' }),
  sort: choice({ options: { created: 'Created', visited: 'Visited' }, default: 'created' }),
  chat: object({ quick: bool({ default: true }), modes: list(object({ id: text(), hidden: bool({ default: false }) }), { default: [] }) }),
};
