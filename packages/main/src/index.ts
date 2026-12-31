import { app } from 'electron';
import type { AppInitConfig } from './AppInitConfig.ts';
import { initAppEnvironment } from './app-environment.ts';
import { ApiServer } from './modules/api-server/ApiServer.ts';
import { reloadApiOnRebuild } from './modules/api-server/dev-reloader.ts';
import { initializeMainLogCapture } from './modules/api-server/logger.ts';
import { endSoonAfterQuit } from './modules/app-end.ts';
import { openAppLinks } from './modules/app-links.ts';
import { installAppMenu } from './modules/app-menu.ts';
import { offerUpdates } from './modules/app-updates.ts';
import { tellOfAttention } from './modules/attention.ts';
import { installBrowser } from './modules/browser/BrowserManager.ts';
import { keepDrafts } from './modules/drafts.ts';
import { installMedia } from './modules/media.ts';
import { servePacks } from './modules/pack-protocol.ts';
import { guardAppPages } from './modules/page-guards.ts';
import { registerPrivilegedSchemes } from './modules/privileged-schemes.ts';
import { installRendererLog } from './modules/renderer-log.ts';
import { requireSingleInstance } from './modules/single-instance.ts';
import { installSpeechRecognition } from './modules/speech-recognition/SpeechRecognition.ts';
import { SplashScreen } from './modules/splash-screen/SplashScreen.ts';
import { holdTerminalSessionsForTheApp } from './modules/terminal-sessions.ts';
import { connectTerminalViews } from './modules/terminal-views.ts';
import { offerTour, runAsTour } from './modules/tour.ts';
import { answerWindowRequests } from './modules/window-requests.ts';
import { WindowManager } from './modules/WindowManager.ts';

/**
 * Starts the app: everything this process is made of, in the order it has to come. Settles once the main window is open,
 * or the person has been told why it can't be and the app is quitting.
 *
 * What is above `whenReady` has to be: Electron takes the sandbox, the switch and the schemes only before it is ready,
 * and a page, a link or a second launch may come as soon as it is. The app that a tour was opened from may go at any time.
 */
export async function initApp({ renderer, preload }: AppInitConfig): Promise<void> {
  // What this run is called and where its data is, which everything below reads
  const { isTour } = initAppEnvironment();
  initializeMainLogCapture();
  // Ends this process when another one is running over the same data
  requireSingleInstance(app);
  endSoonAfterQuit(app);

  // Every page runs in Chromium's sandbox, whatever the window or the view it is in asks for
  app.enableSandbox();
  // Chromium's handling of media keys has macOS ask the person for access to Apple Music
  app.commandLine.appendSwitch('disable-features', 'MediaSessionService,HardwareMediaKeyHandling');
  registerPrivilegedSchemes();
  // Both hold a page from the moment it is made, the splash screen's first
  guardAppPages(app, renderer instanceof URL ? renderer.origin : undefined);
  installRendererLog(app);

  const splashScreen = new SplashScreen(app);
  const apiServer = new ApiServer();
  const windows = new WindowManager({ renderer, preload, apiServer, splashScreen });
  const openMainWindow = () => windows.openMainWindow();
  openAppLinks(app, openMainWindow);
  if (isTour) void runAsTour(app, openMainWindow);
  app.on('window-all-closed', () => {
    // On macOS an app stays when its windows have gone, and its dock icon opens one again. A tour is over then
    if (process.platform !== 'darwin' || isTour) app.quit();
  });
  // Before the API, so that the app holds every terminal session from the first one
  void holdTerminalSessionsForTheApp(app);

  await app.whenReady();
  splashScreen.show();
  const updates = offerUpdates(app, openMainWindow);
  installAppMenu(app, updates?.lookForPerson);

  // What a window's page loads and what it asks for, answered before there is a window
  installMedia();
  servePacks();
  answerWindowRequests();
  keepDrafts();
  tellOfAttention(openMainWindow);
  connectTerminalViews();
  installSpeechRecognition();
  installBrowser();
  if (!isTour) offerTour(app, openMainWindow);

  apiServer.start(app);
  reloadApiOnRebuild(apiServer);
  await windows.start(app);
  // Last, since nothing waits for it, and it is told of in a window
  void updates?.look();
}
