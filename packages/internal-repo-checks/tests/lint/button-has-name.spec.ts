// The lint rule `apack/button-has-name` (`scripts/lint/button-has-name.ts`), run as `lint:check` runs it: by eslint, over a
// template `vue-eslint-parser` read.
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import * as vueParser from 'vue-eslint-parser';
import { apack } from '../../../../scripts/lint/index.ts';

const reports = (template: string): number =>
  new Linter()
    .verify(
      `<template>${template}</template>`,
      {
        files: ['**/*.vue'],
        languageOptions: { parser: vueParser as Linter.Parser },
        plugins: { apack },
        rules: { 'apack/button-has-name': 'error' },
      },
      'Panel.vue',
    )
    .map((message) => {
      expect(message.ruleId, message.message).toBe('apack/button-has-name');
      return message;
    }).length;

describe('a button a screen reader has no name for', () => {
  it.each([
    ['only an icon', '<button @click="close"><X /></button>'],
    ['an icon in a wrapper', '<button><span class="p-1"><X :size="12" /></span></button>'],
    ['an empty name', '<button aria-label=""><X /></button>'],
    ['text no one is read', '<button><span aria-hidden="true">x</span></button>'],
    ['an image with no text', '<button><img src="a.png"></button>'],
    ['something else in the role', '<div role="button" tabindex="0"><X /></div>'],
    ["the design system's button", '<Button size="icon"><X /></Button>'],
    ['a trigger that draws its own', '<DialogClose><X /></DialogClose>'],
  ])('is reported: %s', (_what, template) => {
    expect(reports(template)).toBe(1);
  });

  it.each([
    ['text', '<button>Close</button>'],
    ['an interpolation', '<button><X /> {{ label }}</button>'],
    ['an aria-label', '<button aria-label="Close"><X /></button>'],
    ['a bound one', '<button :aria-label="label"><X /></button>'],
    ['a title', '<button title="Close"><X /></button>'],
    ['attributes it is handed', '<button v-bind="$attrs"><X /></button>'],
    ['a slot its user fills', '<button><slot /></button>'],
    ['an icon that names itself', '<button><X aria-label="Close" /></button>'],
    ['an image that does', '<button><img src="a.png" alt="Close"></button>'],
    ['text a search marks words in', '<Button><Highlight :text="name" :query="query" /></Button>'],
    ['nobody to read it to', '<button aria-hidden="true"><X /></button>'],
    ['a trigger whose button is the one inside', '<DialogClose as-child><button>Close</button></DialogClose>'],
  ])('is not one with %s', (_what, template) => {
    expect(reports(template)).toBe(0);
  });
});
