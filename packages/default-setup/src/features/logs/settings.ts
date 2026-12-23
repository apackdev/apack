import { bool, list, number, text } from '@apackdev/sdk/define';

export const settings = {
  maxLogs: number({ default: 1000, min: 100, max: 10000, step: 1 }),
  excludedSources: list(text(), { default: [] }),
  showAppEvents: bool({ default: false }),
};
