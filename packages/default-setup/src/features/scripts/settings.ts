import { number, record } from '@apackdev/sdk/define';

export const settings = {
  /**
   * By category: one of the nine colours of the app's tags. A category without one has the colour its name gives it. They are
   * chosen where they are seen, in the list of scripts
   */
  categoryColors: record(number({ min: 1, max: 9, step: 1 }), { readOnly: true, default: {} }),
};
