// The Packs surface's state: what the Packs view shows, and what it asks of the packs. The renderer pairs it with the
// view's components.
import type { Outcome, Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { createLogger } from '@apackdev/sdk/logger';
import { hostState } from '../../../state.ts';
import type { AppPackSourceSummary, InstalledPackSummary } from '../../../packs/registry.ts';
import type { PacksAsks } from '../asks.ts';
import type { PackInstallRequest } from './install-url.ts';

export type { AppPackSourceSummary, InstalledPackSummary };

const logger = createLogger('host/packs');

export interface PacksContext {
  packs: InstalledPackSummary[];
  appPackSources: AppPackSourceSummary[];
  appPackSourceProblems: { id: string; message: string }[];
  selectedPackId: string | null;
  installing: string | null;
  /** An install a link outside the app asked for, waiting for the user's yes */
  reviewingInstall: PackInstallRequest | null;
  confirmingUninstall: string | null;
  updatingPackId: string | null;
  error: string | null;
}

type PacksEvent =
  | { type: 'UI.INSTALL'; packSlug: string; sourceKind?: string }
  | { type: 'UI.REVIEW_INSTALL'; request: PackInstallRequest }
  | { type: 'UI.CONFIRM_INSTALL' }
  | { type: 'UI.DECLINE_INSTALL' }
  | { type: 'UI.INSTALL_LINK_REFUSED'; problem: string }
  | { type: 'UI.REPLACE'; packId: string; packSlug: string; sourceKind?: string }
  | { type: 'UI.RESTORE'; packId: string; sourceRevision: string }
  | { type: 'UI.UNINSTALL'; packId: string }
  | { type: 'UI.CONFIRM_UNINSTALL'; packId: string }
  | { type: 'UI.CANCEL_UNINSTALL' }
  | { type: 'UI.TOGGLE_ENABLED'; packId: string }
  | { type: 'UI.SELECT_PACK'; packId: string }
  | { type: 'UI.BACK' }
  | { type: 'UI.DISMISS_ERROR' }
  | { type: 'UI.REFRESH' }
  | { type: 'UI.UPDATE'; packId: string }
  | { type: 'UI.UPDATE_APP'; packId: string; sourceRevision: string }
  | { type: 'UI.CHECK_UPDATES' }
  /** The three ways the view resolves one content offer */
  | { type: 'UI.RESTORE_CONTENT'; packId: string; key: string }
  | { type: 'UI.DISMISS_OFFER'; packId: string; key: string }
  | { type: 'UI.DELETE_CONTENT'; packId: string; key: string };

type Args<K extends keyof PacksAsks> = PacksAsks[K]['args'];

type PacksShape = {
  data: PacksContext;
  calls: {
    install: { readonly single: Args<'install'> };
    replace: { readonly single: Args<'replace'> };
    restore: { readonly single: Args<'restore'> };
    uninstall: { readonly single: Args<'uninstall'> };
    update: { readonly single: Args<'update'> };
    updateFromApp: { readonly single: Args<'updateFromApp'> };
    toggleEnabled: { readonly many: Args<'toggleEnabled'> };
    refresh: 'single';
    checkForUpdates: 'single';
    restoreContentItem: { readonly many: Args<'restoreContentItem'> };
    dismissContentOffer: { readonly many: Args<'dismissContentOffer'> };
    deleteContentItem: { readonly many: Args<'deleteContentItem'> };
  };
};

export const packsChrome: SurfaceChrome<Value<PacksShape>> = {
  default: { label: 'Packs', target: 'idle' },
};

/** What the view shows of an operation once it has ended: why it was refused, if it was */
const problemOf = (outcome: Outcome<unknown, { message: string }>) => (outcome.ok ? {} : { error: outcome.failure.message });

const packsState = hostState<PacksShape, PacksEvent>()({
  data: {
    packs: [],
    appPackSources: [],
    appPackSourceProblems: [],
    selectedPackId: null,
    installing: null,
    reviewingInstall: null,
    confirmingUninstall: null,
    updatingPackId: null,
    error: null,
  },
  follows: (follow) => ({
    list: follow('packs', 'list', {
      updated: (update) => {
        if (update.ok) return { data: update.value };
        logger.error(`The packs can't be shown: ${update.failure.message}`);
      },
    }),
  }),
  calls: ({ single, many }) => ({
    install: single('packs', 'install', { done: (outcome) => ({ data: { installing: null, ...problemOf(outcome) } }) }),
    replace: single('packs', 'replace', { done: (outcome) => ({ data: { installing: null, ...problemOf(outcome) } }) }),
    restore: single('packs', 'restore', { done: (outcome) => ({ data: { installing: null, ...problemOf(outcome) } }) }),
    uninstall: single('packs', 'uninstall', { done: (outcome) => ({ data: { confirmingUninstall: null, ...problemOf(outcome) } }) }),
    update: single('packs', 'update', { done: (outcome) => ({ data: { updatingPackId: null, ...problemOf(outcome) } }) }),
    updateFromApp: single('packs', 'updateFromApp', { done: (outcome) => ({ data: { updatingPackId: null, ...problemOf(outcome) } }) }),
    toggleEnabled: many('packs', 'toggleEnabled', { done: (outcome) => ({ data: problemOf(outcome) }) }),
    refresh: single('packs', 'refresh', { done: (outcome) => ({ data: problemOf(outcome) }) }),
    checkForUpdates: single('packs', 'checkForUpdates', { done: (outcome) => ({ data: problemOf(outcome) }) }),
    restoreContentItem: many('packs', 'restoreContentItem', { done: (outcome) => ({ data: problemOf(outcome) }) }),
    dismissContentOffer: many('packs', 'dismissContentOffer', { done: (outcome) => ({ data: problemOf(outcome) }) }),
    deleteContentItem: many('packs', 'deleteContentItem', { done: (outcome) => ({ data: problemOf(outcome) }) }),
  }),
  on: {
    'UI.INSTALL': (event, { call, snapshot }) => {
      if (snapshot.pending.install || snapshot.pending.replace || snapshot.pending.restore) return;
      call('install', { packSlug: event.packSlug, sourceKind: event.sourceKind });
      return { data: { installing: event.packSlug, error: null } };
    },
    // The first link stays until it is answered: a second one can't change what the user is about to agree to
    'UI.REVIEW_INSTALL': (event, { data }) => {
      if (data.reviewingInstall) return;
      return { data: { reviewingInstall: event.request, selectedPackId: null } };
    },
    'UI.CONFIRM_INSTALL': (_event, { call, data, snapshot }) => {
      const request = data.reviewingInstall;
      if (!request) return;
      if (snapshot.pending.install || snapshot.pending.replace || snapshot.pending.restore) {
        return {
          data: {
            reviewingInstall: null,
            error: `${request.packSlug} was not installed: another pack is being installed. Open the link again once it is done.`,
          },
        };
      }
      call('install', request);
      return { data: { reviewingInstall: null, installing: request.packSlug, error: null } };
    },
    'UI.DECLINE_INSTALL': () => ({
      data: { reviewingInstall: null },
    }),
    'UI.INSTALL_LINK_REFUSED': (event) => ({
      data: { error: `apack didn't install the pack a link asked for: ${event.problem}.` },
    }),
    'UI.REPLACE': (event, { call, snapshot }) => {
      if (snapshot.pending.install || snapshot.pending.replace || snapshot.pending.restore) return;
      call('replace', { packId: event.packId, packSlug: event.packSlug, sourceKind: event.sourceKind });
      return { data: { installing: event.packSlug, error: null } };
    },
    'UI.RESTORE': (event, { call, snapshot }) => {
      if (snapshot.pending.install || snapshot.pending.replace || snapshot.pending.restore) return;
      call('restore', { packId: event.packId, sourceRevision: event.sourceRevision });
      return { data: { installing: event.packId, error: null } };
    },
    'UI.CONFIRM_UNINSTALL': (event) => ({
      data: { confirmingUninstall: event.packId },
    }),
    'UI.CANCEL_UNINSTALL': () => ({
      data: { confirmingUninstall: null },
    }),
    'UI.UNINSTALL': (event, { call }) => {
      call('uninstall', { packId: event.packId });
    },
    'UI.TOGGLE_ENABLED': (event, { call }) => {
      call('toggleEnabled', { packId: event.packId });
    },
    'UI.SELECT_PACK': (event) => ({
      data: { selectedPackId: event.packId },
    }),
    'UI.BACK': () => ({
      data: { selectedPackId: null },
    }),
    'UI.DISMISS_ERROR': () => ({
      data: { error: null },
    }),
    'UI.REFRESH': (_event, { call }) => {
      call('refresh');
    },
    'UI.UPDATE_APP': (event, { call, snapshot }) => {
      if (snapshot.pending.update || snapshot.pending.updateFromApp) return;
      call('updateFromApp', { packId: event.packId, sourceRevision: event.sourceRevision });
      return { data: { updatingPackId: event.packId, error: null } };
    },
    'UI.UPDATE': (event, { call, snapshot }) => {
      if (snapshot.pending.update || snapshot.pending.updateFromApp) return;
      call('update', { packId: event.packId });
      return { data: { updatingPackId: event.packId, error: null } };
    },
    'UI.CHECK_UPDATES': (_event, { call }) => {
      call('checkForUpdates');
    },
    'UI.RESTORE_CONTENT': (event, { call }) => {
      call('restoreContentItem', { packId: event.packId, key: event.key });
    },
    'UI.DISMISS_OFFER': (event, { call }) => {
      call('dismissContentOffer', { packId: event.packId, key: event.key });
    },
    'UI.DELETE_CONTENT': (event, { call }) => {
      call('deleteContentItem', { packId: event.packId, key: event.key });
    },
  },
});

export type PacksState = typeof packsState;
export default packsState;
