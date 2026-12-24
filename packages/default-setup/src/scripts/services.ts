// What a script calls as `services` beside the app's own: what this pack's features give, for its shipped scripts and for the
// editor that the user's are written in. Written out by the service rather than taken from the features, whose types hold all
// of the pack: the editor's declarations are made of this. `tests/features/scripts/services.spec.ts` holds the two together.
import type { cliService } from '#features/code/be/services/cli.ts';
import type { codexService } from '#features/code/be/services/codex/index.ts';
import type { flows } from '#features/flows/services.ts';
import type { libraryService } from '#features/library/be/services/library.ts';
import type { githubService } from '#features/pullRequests/be/github.ts';
import type { data, scripts } from '#features/scripts/services.ts';
import type { artifactService } from '#features/threads/be/services/artifact.ts';
import type { chatService } from '#features/threads/be/services/chat.ts';
import type { threadsService } from '#features/threads/be/services/threads.ts';

export interface PackServices {
  artifact: typeof artifactService;
  chat: typeof chatService;
  cli: typeof cliService;
  codex: typeof codexService;
  data: typeof data;
  flows: typeof flows;
  github: typeof githubService;
  library: typeof libraryService;
  scripts: typeof scripts;
  threads: typeof threadsService;
}

declare module '@apackdev/sdk/define' {
  interface ScriptServices extends PackServices {}
}
