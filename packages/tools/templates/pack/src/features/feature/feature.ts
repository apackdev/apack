import { defineFeature, type CommandScope } from '@apackdev/sdk/define';
import { create, query } from '#generated/ears.ts';
import { __ENTITY__ } from './entities.ts';

export const __FEATURE__ = defineFeature({
  description: __DESCRIPTION__,
  entities: { __ENTITY__ },
  // What its page shows: read again after every change to what it reads
  views: {
    all: () => query('__ENTITY__').orderBy('createdAt', 'desc').pick(['title', 'body']),
  },
  // What it can be asked. One that throws has changed nothing
  commands: {
    add: ({ title }: { title: string }, { refuse }: CommandScope<'untitled'>) => {
      if (!title.trim()) throw refuse('untitled', 'Give it a title');
      return create('__ENTITY__', { title: title.trim() }).id();
    },
  },
  surface: { label: __LABEL__, icon: __ICON__, page: './page.vue' },
});
