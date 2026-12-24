// The settings of the app itself, which packs and windows read. They are written as a pack writes its own, and the app keeps
// them whether or not a pack is there.
import type { SettingsDefinition } from '../framework/settings-definition.ts';
import { bool, choice, defaultsOf, list, nullable, object, objectSchema, optional, record, text, type Held } from './fields.ts';

const appSettings = {
  appearance: choice({
    options: { system: 'System', dark: 'Dark', light: 'Light' },
    default: 'dark',
    control: 'segmented',
    label: 'Appearance',
    help: 'System matches your computer’s setting.',
  }),
  shortcuts: record(nullable(text()), {
    default: {},
    label: 'Shortcuts',
    help: 'The shortcuts that differ from their defaults, by the name of the command: cmd+shift+k, or null for no shortcut.',
  }),
  attention: object(
    {
      notifications: bool({
        default: true,
        label: 'Notifications',
        help: 'Shown while you’re in another app. Click one to go to what it’s about.',
      }),
      dockBadge: bool({
        default: true,
        label: 'Badge on the app icon',
        help: 'The number of things waiting for you. On macOS, apack needs permission to send notifications. Not available on Windows.',
      }),
    },
    { label: 'Needs you', help: 'How apack tells you that something is waiting for you, failed or finished.' },
  ),
  personal: object(
    {
      name: optional(text({ label: 'Full name', help: "How you'd like to be addressed.", placeholder: 'John Doe' })),
      phoneNumber: optional(text({ label: 'Phone number', placeholder: '(555) 123-4567' })),
      address: object(
        {
          street: optional(text({ label: 'Street address', placeholder: '123 Main Street' })),
          street2: optional(text({ label: 'Apartment / Suite', placeholder: 'Apt 4B, Suite 200, etc.' })),
          city: optional(text({ label: 'City', placeholder: 'New York' })),
          state: optional(text({ label: 'State', placeholder: 'NY' })),
          postalCode: optional(text({ label: 'ZIP code', placeholder: '12345' })),
          country: optional(
            choice({
              options: {
                US: 'United States',
                CA: 'Canada',
                MX: 'Mexico',
                GB: 'United Kingdom',
                AU: 'Australia',
                DE: 'Germany',
                FR: 'France',
                JP: 'Japan',
                CN: 'China',
                IN: 'India',
                BR: 'Brazil',
                other: 'Other',
              },
              label: 'Country',
            }),
          ),
        },
        { label: 'Address' },
      ),
    },
    { label: 'Contact' },
  ),
  projects: list(object({ name: text(), directories: list(text()), color: text() }), { default: [] }),
};

export interface AppSettings extends Held<typeof appSettings> {}
export type AppProject = AppSettings['projects'][number];

/** @internal */
export const _appSettingsDefinition: SettingsDefinition = {
  title: 'App',
  schema: objectSchema(appSettings),
  defaults: defaultsOf(appSettings),
};
