import { hostDeclaration, provideHostState, runWindowStorageMigrations, type ShellRuntime } from '@apackdev/host/fe';
import { createApp } from 'vue';
import App from './views/App.vue';
import '@apackdev/ui/tokens.css';
import './style.css';
import { startAppearance } from './boot/appearance';
import { closeOnItsKey } from './boot/close-key';
import { loadMonacoWhenIdle } from './boot/monaco.ts';
import { installFromLink } from '@/runtime/install-link';
import { settingsPort } from '@/runtime/settings';
import { hostFrontend } from '@/views/host-frontend';
import { createAppShell } from '@/runtime/shell';
import { bindRendererHost, onRendererDispose } from '@/runtime';
import { fePacks } from '@/runtime/packs';
import { handleVueError, installGlobalErrorHandling, reportRendererError } from '@/boot/errors';
import { e2eSystems, type E2eSystems } from '@/transport/e2e-door';

declare const __APP_VERSION__: string;

declare global {
  interface Window {
    applicationState: ShellRuntime;
    __disableOnboardingUI?: () => void;
    /** The E2E suite's sends and asks to the backend's systems (`transport/e2e-door.ts`) */
    __e2eSystems?: E2eSystems;
    appVersion: string;
  }
}

installGlobalErrorHandling();
startAppearance(settingsPort);

const query = new URLSearchParams(window.location.search);
const isSurfacePopout = query.get('popout') === 'surface';
const initialSurfaceId = isSurfacePopout ? (query.get('surfaceId') ?? undefined) : undefined;
if (isSurfacePopout) closeOnItsKey();

// --- Pre-actor initialization ---
window.appVersion = __APP_VERSION__;
console.log(`apack v${__APP_VERSION__}`);
runWindowStorageMigrations(localStorage, __APP_VERSION__);

// The only frontend registered before the shell starts. Every *pack's* frontend — the one the app ships
// among them — is loaded by the shell once the bus says which packs are running, through one path.
fePacks.registerPackFE({ kind: 'native', declaration: hostDeclaration }, hostFrontend);

// The SDK's frontend code (lookups, navigation, sends, the secrets client) reaches this window's app from here on:
// bound before the application actor is created, since creating it builds its surfaces' state, and before any
// external pack frontend loads
// Read by the binding above before it is assigned below, so `const` would not compile: a const needs its
// initializer, and this one cannot have one until the actor exists. prefer-const misses the closure read.
// eslint-disable-next-line prefer-const
let createdApplication: typeof applicationState | undefined;
bindRendererHost(() => createdApplication?.system);

// The shell starts with the surfaces registered above, its default the one a pack claims
export const applicationState = createAppShell(
  {
    initialSurfaceId,
    ownsLastActiveSurface: !isSurfacePopout,
  },
  (defect) => {
    const error = defect.error ?? new Error(defect.message);
    console.error('Application State Error:', error);
    reportRendererError('application-state', error);
    window.__showErrorPage?.('Something went wrong', error instanceof Error ? error.stack || error.message : String(error));
  },
);

createdApplication = applicationState;
applicationState.start();
onRendererDispose(() => applicationState.stop());

window.applicationState = applicationState;

window.__disableOnboardingUI = () => {
  applicationState.send({ type: 'ONBOARDING_COMPLETE' });
  console.log('Onboarding UI hiding disabled');
};

// oxlint-disable-next-line apack/reserved -- where the door is
window.__e2eSystems = e2eSystems;

// Listen for deep link protocol actions (apack://install?pack=...)
window.electronAPI?.protocolAction?.onAction(({ action, params }) => {
  if (action === 'install') void installFromLink(params);
});

const app = createApp(App);
provideHostState(app, applicationState.system);

app.config.errorHandler = (err, _instance, info) => {
  handleVueError(err, info);
};

app.mount('#app');
onRendererDispose(() => app.unmount());

window.electronAPI?.rendererReady?.();
loadMonacoWhenIdle();

// External pack FE extensions load from the application actor, each time this window's bus
// subscription is established: a failed query is retried on the next connection.
