import type { SettingsDefinition } from '@apackdev/sdk/framework';

/** The host owns app preferences, whether or not any pack is installed. */
export const appSettingsDefinition: SettingsDefinition = {
  'title': 'App',
  'description': 'Settings of apack itself.',
  'defaults': {
    'appearance': 'dark',
    'shortcuts': {},
    'attention': { 'notifications': true, 'dockBadge': true },
    'personal': {},
    'projects': [],
  },
  'schema': {
    'type': 'object',
    'properties': {
      'appearance': {
        'title': 'Appearance',
        'description': 'System matches your computer’s setting.',
        'type': 'string',
        'enum': ['system', 'dark', 'light'],
        'x-labels': { 'system': 'System', 'dark': 'Dark', 'light': 'Light' },
        'x-control': 'segmented',
      },
      'shortcuts': {
        'title': 'Shortcuts',
        'description': 'The shortcuts that differ from their defaults, by the name of the command: cmd+shift+k, or null for no shortcut.',
        'type': 'object',
        'additionalProperties': { 'type': ['string', 'null'] },
      },
      'attention': {
        '$ref': '#/definitions/AppAttention',
        'title': 'Needs you',
        'description': 'How apack tells you that something is waiting for you, failed or finished.',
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
    'required': ['appearance', 'shortcuts', 'attention', 'personal', 'projects'],
    'additionalProperties': false,
    '$schema': 'http://json-schema.org/draft-07/schema#',
    'definitions': {
      'AppAttention': {
        'type': 'object',
        'properties': {
          'notifications': {
            'type': 'boolean',
            'title': 'Notifications',
            'description': 'Shown while you’re in another app. Click one to go to what it’s about.',
          },
          'dockBadge': {
            'type': 'boolean',
            'title': 'Badge on the app icon',
            'description':
              'The number of things waiting for you. On macOS, apack needs permission to send notifications. Not available on Windows.',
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
