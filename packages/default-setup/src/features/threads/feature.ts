import { defineFeature } from '@apackdev/sdk/define';
import { artifacts } from '../../extensions/artifacts/artifacts.ts';
import { blocks } from '../../extensions/blocks/blocks.ts';
import { threadsCommands } from './be/commands.ts';
import { searchThreads } from './be/find.ts';
import { artifactService } from './be/services/artifact.ts';
import { chatService } from './be/services/chat.ts';
import { threadsSystem } from './be/system.ts';
import { threadViews } from './be/views.ts';
import { Artifact, Block, BlockText, Message, MessageText, relations, Thread, ToolEntry } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { settings } from './settings.ts';

export const threads = defineFeature({
  description: 'Chat with agents and keep track of your threads and artifacts.',
  entities: { Thread, Message, Block, BlockText, MessageText, ToolEntry, Artifact },
  relations,
  settings,
  settingsLayout: [
    { fields: ['chat'] },
    { title: 'Voice', fields: ['recordingLimitMinutes'] },
    {
      title: 'Thread lists',
      fields: ['clickToChat', 'showOnlyRootThreads', 'skipArchiveConfirm', 'recentThreadsLimit', 'recentThreadsSortOrder'],
    },
    { title: 'Statuses and tags', fields: ['statuses', 'tags', 'chatStates'] },
    { title: 'Export and import', component: './fe/settings/ExportAndImport.vue' },
  ],
  views: threadViews,
  commands: threadsCommands,
  search: searchThreads,
  flowEvents,
  system: threadsSystem,
  surface: {
    label: 'Threads',
    icon: 'BotMessageSquare',
    default: true,
    defaultVisible: true,
    state: './fe/state.ts',
    canvas: {
      list: './fe/canvas/list.vue',
      kanban: './fe/canvas/kanban.vue',
      create: './fe/canvas/ThreadDetail.vue',
      view: './fe/canvas/ThreadDetail.vue',
      dashboard: './fe/canvas/agent/canvas.vue',
    },
    chat: './fe/chat/chat.vue',
    chrome: './fe/chrome.ts',
    opens: ['Thread'],
    // What the chat does, where it is drawn: a popout has none, and closes by the key that closes a tab here
    palette: [
      {
        id: 'dictate',
        title: 'Voice input (hold)',
        shortcut: 'cmd+r',
        everywhere: true,
        when: 'hasChat',
        event: { type: 'DICTATE' },
        released: { type: 'DICTATION_ENDED' },
      },
      {
        id: 'quick-prompts',
        title: 'Show or hide quick prompts',
        shortcut: 'cmd+d',
        everywhere: true,
        when: 'hasChat',
        event: { type: 'TOGGLE_QUICK_PROMPTS' },
      },
      {
        id: 'threads-list',
        title: 'Show or hide thread sidebar',
        shortcut: 'cmd+e',
        everywhere: true,
        when: 'hasChat',
        event: { type: 'TOGGLE_THREADS' },
      },
      {
        id: 'recent-threads',
        title: 'Show or hide recent threads',
        shortcut: 'ctrl+space',
        everywhere: true,
        when: 'hasChat',
        event: { type: 'TOGGLE_RECENT_THREADS' },
      },
      {
        id: 'close-tab',
        title: 'Close tab',
        shortcut: 'cmd+w',
        when: 'hasChat',
        repeats: true,
        event: { type: 'CLOSE_ACTIVE_TAB' },
      },
      { id: 'tour', title: 'Take the tour', everywhere: true, when: 'hasChat', event: { type: 'TAKE_TOUR' } },
    ],
  },
  designation: 'threads',
  services: { chat: chatService, artifact: artifactService },
  references: {
    types: {
      thread: {
        category: 'threads',
        icon: 'History',
        svgElements: [
          ['path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }],
          ['path', { d: 'M3 3v5h5' }],
          ['path', { d: 'M12 7v5l4 2' }],
        ],
      },
    },
    categories: { threads: { label: 'Threads', icon: 'History', useItems: './fe/references.ts' } },
  },
  artifacts,
  blocks,
});
