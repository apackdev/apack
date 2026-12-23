import type { SettingsDefinition } from '@apackdev/sdk/framework';

/** The host owns app preferences, whether or not any pack is installed. */
export const appSettingsDefinition: SettingsDefinition = {
  'title': 'App',
  'description': 'Host-owned application preferences.',
  'defaults': {
    'appearance': 'dark',
    'hotkeys': {
      'switchSurfaceUp': {
        'key': 'ArrowUp',
        'modifiers': ['cmd', 'option'],
      },
      'switchSurfaceDown': {
        'key': 'ArrowDown',
        'modifiers': ['cmd', 'option'],
      },
      'toggleInspectionPanel': {
        'key': 'b',
        'modifiers': ['cmd'],
      },
    },
    'attention': { 'notifications': true, 'dockBadge': true },
    'personal': {},
    'projects': [],
  },
  'schema': {
    'type': 'object',
    'properties': {
      'appearance': {
        'title': 'Appearance',
        'description': 'Whether the app is dark or light. System follows what this computer is set to.',
        'type': 'string',
        'enum': ['system', 'dark', 'light'],
        'x-labels': { 'system': 'System', 'dark': 'Dark', 'light': 'Light' },
        'x-control': 'segmented',
      },
      'hotkeys': {
        '$ref': '#/definitions/ApplicationHotkeys',
        'title': 'Keyboard shortcuts',
        'description': 'Keys that work on every surface.',
      },
      'attention': {
        '$ref': '#/definitions/AppAttention',
        'title': 'What needs you',
        'description': 'How you are told of what waits for you, has failed or is done.',
      },
      'personal': {
        '$ref': '#/definitions/AppPersonalInfo',
        'title': 'Contact',
      },
      'projects': {
        'type': 'array',
        'items': {
          '$ref': '#/definitions/AppProject',
        },
      },
    },
    'required': ['appearance', 'hotkeys', 'attention', 'personal', 'projects'],
    'additionalProperties': false,
    '$schema': 'http://json-schema.org/draft-07/schema#',
    'definitions': {
      'KeyboardShortcut': {
        'type': 'object',
        'properties': {
          'key': {
            'type': 'string',
          },
          'modifiers': {
            'type': 'array',
            'items': {
              'type': 'string',
            },
          },
          'global': {
            'type': 'boolean',
          },
        },
        'required': ['key', 'modifiers'],
        'additionalProperties': false,
        'x-control': 'shortcut',
      },
      'ApplicationHotkeys': {
        'type': 'object',
        'properties': {
          'switchSurfaceUp': {
            '$ref': '#/definitions/KeyboardShortcut',
            'title': 'Previous surface',
            'description': 'Open the surface above the open one in the toolbar.',
          },
          'switchSurfaceDown': {
            '$ref': '#/definitions/KeyboardShortcut',
            'title': 'Next surface',
            'description': 'Open the surface below the open one in the toolbar.',
          },
          'toggleInspectionPanel': {
            '$ref': '#/definitions/KeyboardShortcut',
            'title': 'Side panel',
            'description': 'Show or hide it.',
          },
        },
        'required': [],
        'additionalProperties': false,
      },
      'AppAttention': {
        'type': 'object',
        'properties': {
          'notifications': {
            'type': 'boolean',
            'title': 'Notifications',
            'description': 'While you are in another app, one for each thing. Click it to go there.',
          },
          'dockBadge': {
            'type': 'boolean',
            'title': 'Count on the app’s icon',
            'description': 'How many things wait for you. macOS shows it only if the app may send notifications; Windows never does.',
          },
        },
        'required': ['notifications', 'dockBadge'],
        'additionalProperties': false,
      },
      'AppAddress': {
        'type': 'object',
        'properties': {
          'street': {
            'type': 'string',
            'title': 'Street address',
            'x-placeholder': '123 Main Street',
          },
          'street2': {
            'type': 'string',
            'title': 'Apartment / Suite',
            'x-placeholder': 'Apt 4B, Suite 200, etc.',
          },
          'city': {
            'type': 'string',
            'title': 'City',
            'x-placeholder': 'New York',
          },
          'state': {
            'type': 'string',
            'title': 'State',
            'x-placeholder': 'NY',
          },
          'postalCode': {
            'type': 'string',
            'title': 'ZIP code',
            'x-placeholder': '12345',
          },
          'country': {
            'type': 'string',
            'title': 'Country',
            'enum': ['US', 'CA', 'MX', 'GB', 'AU', 'DE', 'FR', 'JP', 'CN', 'IN', 'BR', 'other'],
            'x-labels': {
              'US': 'United States',
              'CA': 'Canada',
              'MX': 'Mexico',
              'GB': 'United Kingdom',
              'AU': 'Australia',
              'DE': 'Germany',
              'FR': 'France',
              'JP': 'Japan',
              'CN': 'China',
              'IN': 'India',
              'BR': 'Brazil',
              'other': 'Other',
            },
          },
        },
        'required': [],
        'additionalProperties': false,
      },
      'AppPersonalInfo': {
        'type': 'object',
        'properties': {
          'name': {
            'type': 'string',
            'title': 'Full name',
            'description': "How you'd like to be addressed.",
            'x-placeholder': 'John Doe',
          },
          'phoneNumber': {
            'type': 'string',
            'title': 'Phone number',
            'description': 'For important notifications.',
            'x-placeholder': '(555) 123-4567',
          },
          'address': {
            '$ref': '#/definitions/AppAddress',
            'title': 'Address',
          },
        },
        'required': [],
        'additionalProperties': false,
      },
      'AppProject': {
        'type': 'object',
        'properties': {
          'name': {
            'type': 'string',
          },
          'directories': {
            'type': 'array',
            'items': {
              'type': 'string',
            },
          },
          'color': {
            'type': 'string',
          },
        },
        'required': ['name', 'directories', 'color'],
        'additionalProperties': false,
      },
    },
  },
};
