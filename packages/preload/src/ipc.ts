// What a window and the main process say to each other: every channel, what is said on it and what is answered.
//
// A page reaches the main process through the bridge alone (`_HostBridge`, `@apackdev/sdk/fe`), so a channel carries
// what a member of the bridge takes and answers, and is typed by it. The preload speaks by these tables (`index.ts`)
// and the main process by the same ones (`packages/main/src/ipc.ts`): a channel that isn't here, or one that is given
// something else than it carries, compiles on neither side.
//
// **The compiler is all that holds them.** What reaches the main process is whatever a page sent, so what it hands on to
// the operating system, or makes part of a path, it checks where it does so.
import type { _HostBridge } from '@apackdev/sdk/fe';

/** What a window asks, and is answered */
export interface WindowAsks {
  'surface:popout': _HostBridge['surfaces']['popout'];
  'tour:open': _HostBridge['tour']['open'];

  'dialog:select-directory': _HostBridge['fileUtils']['selectDirectory'];
  'dialog:select-path': _HostBridge['fileUtils']['selectPath'];
  'file:read': _HostBridge['fileUtils']['readFile'];
  'file:read-base64': _HostBridge['fileUtils']['readFileBase64'];

  'shell:open-external': _HostBridge['shell']['openExternal'];
  'shell:open-terminal-link': _HostBridge['shell']['openTerminalLink'];
  'shell:show-item-in-folder': _HostBridge['shell']['showItemInFolder'];
  'shell:open-path': _HostBridge['shell']['openPath'];
  'shell:trash-item': _HostBridge['shell']['trashItem'];
  'clipboard:write-text': _HostBridge['clipboard']['writeText'];
  'notify:show': _HostBridge['notify']['show'];

  'media:upload': _HostBridge['media']['upload'];

  'speech:is-available': _HostBridge['speechRecognition']['isAvailable'];
  'speech:start': _HostBridge['speechRecognition']['start'];
  'speech:stop': _HostBridge['speechRecognition']['stop'];

  'api:get-status': _HostBridge['apiStatus']['getStatus'];
  'api:open-log-file': _HostBridge['apiStatus']['openLogFile'];
  'app:reload': _HostBridge['apiStatus']['reload'];
  'app:relaunch': _HostBridge['apiStatus']['relaunch'];
  'renderer-log:write': _HostBridge['rendererLog']['write'];

  'browser:get-state': _HostBridge['browser']['getState'];
  'browser:clear-data': _HostBridge['browser']['clearData'];
  'update:get': _HostBridge['update']['get'];

  'drafts:read': _HostBridge['drafts']['read'];
  'drafts:keep': _HostBridge['drafts']['keep'];
  'drafts:erase': _HostBridge['drafts']['erase'];
}

/** What a window tells, and hears nothing back */
export interface WindowTells {
  'window:minimize': _HostBridge['windowControls']['minimize'];
  'window:maximize': _HostBridge['windowControls']['maximize'];
  'window:close': _HostBridge['windowControls']['close'];
  'zoom:changed': _HostBridge['zoom']['notifyZoomChanged'];
  /** Its page has drawn and listens */
  'renderer:ready': _HostBridge['rendererReady'];
  /** It wants a port to the API, on `api:port`, now and each time the API starts */
  'api:request-port': () => void;

  'browser:set-tabs': _HostBridge['browser']['setTabs'];
  'browser:set-place': _HostBridge['browser']['setPlace'];
  'browser:navigate': _HostBridge['browser']['navigate'];
  'browser:control': _HostBridge['browser']['control'];
  'browser:set-zoom': _HostBridge['browser']['setZoom'];
  'browser:find': _HostBridge['browser']['find'];
  'browser:focus': _HostBridge['browser']['focus'];
  'browser:remove-download': _HostBridge['browser']['removeDownload'];
  'browser:set-shortcuts': _HostBridge['pageKeys']['setShortcuts'];
  'browser:give-back-keys': _HostBridge['pageKeys']['giveBack'];
  'attention:set': _HostBridge['attention']['set'];
  'update:install': _HostBridge['update']['install'];
  'update:cancel': _HostBridge['update']['cancel'];
  'update:restart': _HostBridge['update']['restart'];
}

/** What a window tells with a port beside it, keeping the other end */
export interface WindowPorts {
  /** Joins the port to the terminal broker's socket, or to that of the target named */
  'terminal:views': (target: string | undefined) => void;
}

/** What the main process tells a window */
export interface MainTells {
  'api:status': Heard<_HostBridge['apiStatus']['onEvent']>;
  /** The API behind the port of this generation is gone */
  'api:port-closed': (closed: ApiGeneration) => void;
  'speech:event': Heard<_HostBridge['speechRecognition']['onEvent']>;
  /** A link from outside the app, which the window acts on */
  'protocol-action': Heard<_HostBridge['protocolAction']['onAction']>;

  'browser:page': Heard<_HostBridge['browser']['onPage']>;
  'browser:open': Heard<_HostBridge['browser']['onOpen']>;
  'browser:close': Heard<_HostBridge['browser']['onClose']>;
  'browser:key': Heard<_HostBridge['browser']['onKey']>;
  'browser:downloads': Heard<_HostBridge['browser']['onDownloads']>;
  'browser:shortcut': Heard<_HostBridge['pageKeys']['onPressed']>;
  'attention:open': Heard<_HostBridge['attention']['onOpen']>;
  'drafts:left': Heard<_HostBridge['drafts']['onLeft']>;
  'update:changed': Heard<_HostBridge['update']['onChange']>;
  'update:open': Heard<_HostBridge['update']['onOpen']>;
}

/** What the main process tells a window with a port beside it */
export interface MainPorts {
  /** This window's own port to the API */
  'api:port': (sent: ApiGeneration) => void;
}

/** Which of the API processes since the app started a port is to, the first being 1 */
export interface ApiGeneration {
  generation: number;
}

/** What a subscription of the bridge calls: the member takes the callback, and answers how to stop */
type Heard<Subscribe> = Subscribe extends (callback: infer Callback) => () => void ? Callback : never;
