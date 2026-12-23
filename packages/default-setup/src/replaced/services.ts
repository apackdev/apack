// For scripts written against `services`: src/content/actions, src/content/flows, src/content/prompts, src/extensions/steps, src/features/actions, src/features/brain. Goes with the last of them
import type { IdOf } from '@apackdev/sdk/define';
import type { TypedSendToSurface, TypedSendToWindow, TypedTell } from '@apackdev/sdk/events';
import type { Logger } from '@apackdev/sdk/logger';
import { type AppServices, scriptServices } from '@apackdev/sdk/services';
import { packId } from '#generated/ref.ts';
import type { PackNet } from '#generated/state.ts';
import type { actionService } from '../features/actions/be/services/action.ts';
import type { cliService } from '../features/code/be/services/cli.ts';
import type { codexService } from '../features/code/be/services/codex/index.ts';
import type { githubService } from '../features/code/be/services/github.ts';
import type { databaseService } from '../features/database/be/services/database.ts';
import type { libraryService } from '../features/library/be/services/library.ts';
import type { promptService } from '../features/prompts/be/services/prompt.ts';
import type { artifactService } from '../features/threads/be/services/artifact.ts';
import type { chatService } from '../features/threads/be/services/chat.ts';
import type { threadsService } from '../features/threads/be/services/threads.ts';
import type { scriptRepositories } from './repositories.ts';

/** An entity's id, as scripts say it */
export type EntityId = IdOf;

/** What each feature takes, by the name a script calls it: `default-setup/<feature>`, and the host's as `host/<feature>` */
type EventsOf<Side> = {
  [Name in keyof Side & string as Name extends `host/${string}` ? Name : `default-setup/${Name}`]: Side[Name] extends {
    events: infer Events extends { type: string };
  }
    ? Events
    : never;
};

/** What a script is handed as `services` */
export type Services = AppServices & {
  logger: Logger;
  emitter: {
    broadcast: TypedSendToSurface<EventsOf<PackNet['surfaces']>>;
    sendToWindow: TypedSendToWindow<EventsOf<PackNet['surfaces']>>;
    tell: TypedTell<EventsOf<PackNet['systems']>>;
  };
  repository: typeof scriptRepositories;
  chat: typeof chatService;
  artifact: typeof artifactService;
  threads: typeof threadsService;
  cli: typeof cliService;
  codex: typeof codexService;
  github: typeof githubService;
  library: typeof libraryService;
  action: typeof actionService;
  prompt: typeof promptService;
  database: typeof databaseService;
};

/** The services of the script called `label` */
export const servicesForAction = (label: string) => scriptServices({ from: packId, via: `action:${label}` });
