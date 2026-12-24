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
    help: 'Whether the app is dark or light. System follows what this computer is set to.',
  }),
  shortcuts: record(nullable(text()), {
    default: {},
    label: 'Shortcuts',
    help: 'The keys of the commands that have others than they start with, by the name of each: cmd+shift+k, or null for none.',
  }),
  attention: object(
    {
      notifications: bool({
        default: true,
        label: 'Notifications',
        help: 'While you are in another app, one for each thing. Click it to go there.',
      }),
      dockBadge: bool({
        default: true,
        label: 'Count on the app’s icon',
        help: 'How many things wait for you. macOS shows it only if the app may send notifications; Windows never does.',
      }),
    },
    { label: 'What needs you', help: 'How you are told of what waits for you, has failed or is done.' },
  ),
  personal: object(
    {
      name: optional(text({ label: 'Full name', help: "How you'd like to be addressed.", placeholder: 'John Doe' })),
      phoneNumber: optional(text({ label: 'Phone number', help: 'For important notifications.', placeholder: '(555) 123-4567' })),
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
