import type { Value } from '@apackdev/state';
import type { SurfaceChrome, TrailClickEvent } from '@apackdev/sdk/fe';
import { hostState } from '../../../state.ts';
import { createHelpContext, reduceHelp, type HelpContext, type HelpEvent } from './help.ts';

export interface SettingsContext {
  /** The page that is open: one of the app's own by its name, or the path of whose settings it shows (`openSettings`) */
  page: string;
  /** What is searched for in all of the settings, whose results are shown in place of the page */
  query: string;
  help: HelpContext;
}

export type SettingsEvents = { type: 'PAGE.OPEN'; page: string } | { type: 'SEARCH'; query: string } | TrailClickEvent | HelpEvent;

type SettingsShape = {
  data: SettingsContext;
};

export const settingsChrome: SurfaceChrome<Value<SettingsShape>> = {
  default: { label: 'Settings', target: 'idle' },
};

/** The Settings surface's state */
const settingsState = hostState<SettingsShape, SettingsEvents>()({
  data: {
    page: 'application',
    query: '',
    help: createHelpContext(),
  },
  follows: (follow) => ({
    help: follow('help', 'catalog', {
      updated: (update, { data: { help } }) => ({
        data: { help: { ...help, ...(update.ok ? { catalog: update.value, problem: undefined } : { problem: update.failure.message }) } },
      }),
    }),
  }),
  on: {
    TRAIL_CLICK: () => {},
    'HELP.OPEN': (event, { data }) => ({ data: { help: reduceHelp(data.help, event), page: 'help', query: '' } }),
    'HELP.READ': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
    'HELP.BACK': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
    'HELP.SEARCH': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
    'PAGE.OPEN': (event) => ({ data: { page: event.page, query: '' } }),
    'SEARCH': (event) => ({ data: { query: event.query } }),
  },
});

export default settingsState;
