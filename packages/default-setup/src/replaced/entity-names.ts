// For the steps that create and update an entity (`src/extensions/steps/{create,update}`), which offer its types. Goes with them
import { SDK_ENTITIES } from '@apackdev/sdk/types';

/** The types a flow may write: the pack's and the SDK's */
export const entityNames: readonly string[] = [
  'Thread',
  'Message',
  'Block',
  'BlockText',
  'MessageText',
  'ToolEntry',
  'Artifact',
  'AgentSession',
  'Turn',
  'Terminal',
  'Document',
  'BrowserTab',
  'BrowserGroup',
  'BrowserBookmark',
  'BrowserVisit',
  ...Object.values(SDK_ENTITIES),
];
