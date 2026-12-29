import type { AppChannel } from '@apackdev/sdk/utils';

/** What the app of each channel is called, which is also its bundle's name. Preview builds are local: none is published */
export const PRODUCT_NAMES = {
  production: 'apack',
  beta: 'apack Beta',
  preview: 'apack Preview',
} as const satisfies Record<AppChannel, string>;

export type PublishedAppChannel = 'production' | 'beta';

/** What the system knows a channel's app by */
export const appIdOf = (channel: AppChannel): string => (channel === 'production' ? 'dev.apack.app' : `dev.apack.${channel}`);
