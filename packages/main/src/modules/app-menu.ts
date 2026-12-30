import { app, Menu, type App } from 'electron';
import { cliCommandName, installCliCommand } from './cli-command.ts';

/** What the template needs to know about this run, so that building one is a function of its inputs */
export interface AppMenuEnvironment {
  appName: string;
  isPackaged: boolean;
  /** Looks for a newer version, in an app that has any */
  lookForUpdate?: () => Promise<void>;
}

/**
 * The application menu, which is a different thing on each platform.
 *
 * **On macOS it is the app's whole menu bar**, and the only place some commands exist at all, so it carries
 * them — with Cmd+Q bound to hide and Cmd+Shift+Q to quit, because a terminal full of work is not something
 * to lose to a mistyped Cmd+Q. The item with Cmd+Q stands right above Quit, and says that the app keeps running.
 *
 * **Everywhere else no menu bar is drawn**: every window is `frame: false` with the app's own controls
 * (`WindowManager`), so an application menu there contributes nothing a user can see and nothing but global
 * accelerators — which fire wherever focus is, so a terminal cannot refuse them. Electron's *default* menu's
 * are a shell's keys: Ctrl+R reloads the window where a shell searches its history, Ctrl+W closes the window
 * where a shell deletes a word, and Ctrl+C, Ctrl+A, Ctrl+Z and Ctrl+Q are interrupt, line-start, suspend and
 * flow control. So off macOS this is the few accelerators worth having and nothing else, and Electron's
 * default never gets installed.
 *
 * The editing keys need no entry: Chromium runs cut, copy, paste, select-all and undo itself in whatever is
 * focused, and a menu item would only take them from the terminal to do it. App commands are heard by the window's
 * one key handler, after whatever has the focus.
 */
export function appMenuTemplate(
  platform: NodeJS.Platform,
  { appName, isPackaged, lookForUpdate }: AppMenuEnvironment,
): Electron.MenuItemConstructorOptions[] {
  if (platform !== 'darwin') {
    return [
      {
        label: 'View',
        submenu: [
          { role: 'toggleDevTools', accelerator: 'Control+Shift+I' },
          { role: 'togglefullscreen', accelerator: 'F11' },
          // **Page zoom is kept, because `+`, `-` and `0` are not a shell's keys** — the rule above is about
          // the accelerators a terminal cannot refuse, and these are not among them. Installing a menu
          // replaces Electron's default, and nothing else in the app binds Ctrl+0, Ctrl+Plus and Ctrl+Minus:
          // without these entries page zoom would be out of reach there, where the macOS menu keeps all three.
          { role: 'resetZoom', accelerator: 'Control+0' },
          { role: 'zoomIn', accelerator: 'Control+Plus' },
          { role: 'zoomOut', accelerator: 'Control+-' },
        ],
      },
    ];
  }

  return [
    {
      label: appName,
      submenu: [
        { role: 'about' },
        ...(lookForUpdate ? [{ label: 'Check for updates…', click: () => void lookForUpdate() }] : []),
        { type: 'separator' },
        // Only packaged apps bundle the CLI; source runs use the workspace `apack`
        ...(isPackaged
          ? [
              {
                label: `Install '${cliCommandName()}' command in PATH`,
                click: () => void installCliCommand(),
              },
              { type: 'separator' } as const,
            ]
          : []),
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide', accelerator: 'CommandOrControl+H' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        {
          label: `Hide ${appName} and Keep Running`,
          accelerator: 'CommandOrControl+Q',
          click: () => app.hide(),
        },
        {
          label: `Quit ${appName}`,
          accelerator: 'CommandOrControl+Shift+Q',
          click: () => app.quit(),
        },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
}

/** Gives the app its menu, in place of the one Electron makes */
export function installAppMenu({ name, isPackaged }: Pick<App, 'name' | 'isPackaged'>, lookForUpdate?: () => Promise<void>): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate(process.platform, { appName: name, isPackaged, lookForUpdate })));
}
